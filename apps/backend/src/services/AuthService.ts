import { OAuth2Client } from "google-auth-library";
import { AppConfig } from "../config/AppConfig";
import type { UserRow } from "../db/models";
import { emailVerificationRepository } from "../repositories/EmailVerificationRepository";
import { passwordResetRepository } from "../repositories/PasswordResetRepository";
import { userRepository } from "../repositories/UserRepository";
import type { AuthTokenResponse, AuthUser } from "../types/auth";
import {
  BadRequestError,
  ConflictError,
  InternalError,
  NotFoundError,
  UnauthorizedError,
} from "../utils/errors";
import { signAccessToken } from "../utils/jwt";
import { hashPassword, verifyPassword } from "../utils/password";
import { generateToken, hashToken } from "../utils/token";
import { emailService } from "./EmailService";
import type {
  ForgotPasswordInput,
  GoogleInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  UpdateProfileInput,
  VerifyEmailInput,
} from "../types/auth";

class AuthService {
  /** Cooldown between two verification emails for the same account. */
  private static readonly VERIFICATION_RESEND_COOLDOWN_MS = 60_000;

  /** Map a DB row to the public user shape (never leaks the password hash). */
  private toAuthUser(row: UserRow): AuthUser {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      provider: row.provider,
      avatarUrl: row.avatarUrl,
      phone: row.phone,
      city: row.city,
      bio: row.bio,
      emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async issueToken(row: UserRow): Promise<AuthTokenResponse> {
    const token = await signAccessToken({
      sub: row.id,
      email: row.email,
      role: row.role,
    });
    return { token, user: this.toAuthUser(row) };
  }

  /**
   * Create a fresh (single-use, non-expiring) verification token for the user and
   * email the link. Older unused tokens are invalidated on the way.
   */
  private async sendVerificationLink(row: UserRow): Promise<void> {
    const config = AppConfig.load();
    const rawToken = generateToken();

    await emailVerificationRepository.invalidateForUser(row.id);
    await emailVerificationRepository.create({
      userId: row.id,
      tokenHash: hashToken(rawToken),
    });

    const verifyUrl = `${config.appWebUrl}/auth/verify-email?token=${rawToken}`;
    await emailService.sendVerificationEmail(row.email, verifyUrl);
  }

  async register(input: RegisterInput): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase();
    if (await userRepository.findByEmail(email)) {
      throw new ConflictError("Email sudah terdaftar");
    }

    const row = await userRepository.create({
      name: input.name,
      email,
      passwordHash: await hashPassword(input.password),
      role: input.role ?? "wisatawan",
      provider: "local",
    });

    // Soft verification: the account is usable right away, so a mail failure
    // must not block registration.
    try {
      await this.sendVerificationLink(row);
    } catch (error) {
      console.warn("[auth] failed to send verification email", error);
    }

    return this.issueToken(row);
  }

  async login(input: LoginInput): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase();
    const row = await userRepository.findByEmail(email);
    // Generic message to avoid revealing whether the email exists.
    if (!row || !row.passwordHash) {
      throw new UnauthorizedError("Email atau password salah");
    }
    if (!(await verifyPassword(input.password, row.passwordHash))) {
      throw new UnauthorizedError("Email atau password salah");
    }

    await userRepository.touchLastLogin(row.id);
    return this.issueToken(row);
  }

  /** Verify a Google ID token, then resolve or create the local Google user. */
  async googleLogin(input: GoogleInput): Promise<AuthTokenResponse> {
    const config = AppConfig.load();
    const googleClientIds = config.googleClientIds?.length
      ? config.googleClientIds
      : config.googleClientId
        ? [config.googleClientId]
        : [];
    if (googleClientIds.length === 0) {
      throw new InternalError("Google sign-in belum dikonfigurasi");
    }

    let payload;
    try {
      const ticket = await new OAuth2Client().verifyIdToken({
        idToken: input.idToken,
        audience: googleClientIds,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedError("Token Google tidak valid");
    }

    if (!payload?.sub || !payload.email) {
      throw new UnauthorizedError("Akun Google tidak memiliki email");
    }
    if (payload.email_verified !== true) {
      throw new UnauthorizedError("Email akun Google belum terverifikasi");
    }

    const email = payload.email.toLowerCase();
    const resolution = await userRepository.findOrCreateGoogleUser({
      googleId: payload.sub,
      email,
      name: payload.name ?? email.split("@")[0] ?? "Pengguna",
      avatarUrl: payload.picture ?? null,
    });

    if (resolution.status === "missing") {
      throw new UnauthorizedError("Akun tidak ditemukan atau telah dihapus");
    }

    if (resolution.status === "conflict") {
      throw new ConflictError(
        resolution.reason === "google_subject_mismatch"
          ? "Email ini sudah terhubung ke akun Google lain"
          : "Email sudah terdaftar dengan password lokal. Masuk dengan email dan password terlebih dahulu",
      );
    }

    return this.issueToken(resolution.user);
  }

  /**
   * Start the password-reset flow. Always resolves with the same message so a
   * caller cannot tell whether the email is registered.
   */
  async forgotPassword(
    input: ForgotPasswordInput,
  ): Promise<{ message: string }> {
    const message =
      "Jika email terdaftar, tautan reset password telah dikirim.";
    const email = input.email.toLowerCase();
    const row = await userRepository.findByEmail(email);
    if (!row) return { message };

    const config = AppConfig.load();
    const rawToken = generateToken();
    await passwordResetRepository.create({
      userId: row.id,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(
        Date.now() + config.passwordResetTtlMinutes * 60 * 1000,
      ),
    });

    const resetUrl = `${config.appWebUrl}/auth/reset-password?token=${rawToken}`;
    await emailService.sendPasswordResetEmail(row.email, resetUrl);
    return { message };
  }

  async resetPassword(
    input: ResetPasswordInput,
  ): Promise<{ message: string }> {
    const record = await passwordResetRepository.findValidByHash(
      hashToken(input.token),
    );
    if (!record) {
      throw new BadRequestError("Token reset tidak valid atau sudah kedaluwarsa");
    }

    await userRepository.update(record.userId, {
      passwordHash: await hashPassword(input.password),
    });
    await passwordResetRepository.markUsed(record.id);
    return { message: "Password berhasil diperbarui." };
  }

  /**
   * Confirm an email address with the token from the verification link.
   * Idempotent: an already-used token still resolves to a success message, so
   * a page refresh or a double request does not show a false error.
   */
  async verifyEmail(input: VerifyEmailInput): Promise<{ message: string }> {
    const record = await emailVerificationRepository.findByHash(
      hashToken(input.token),
    );
    if (!record) throw new BadRequestError("Tautan verifikasi tidak valid");

    const row = await userRepository.findById(record.userId);
    if (!row) throw new BadRequestError("Tautan verifikasi tidak valid");

    if (record.usedAt) return { message: "Email sudah terverifikasi." };

    await userRepository.update(row.id, {
      emailVerifiedAt: row.emailVerifiedAt ?? new Date(),
    });
    await emailVerificationRepository.invalidateForUser(row.id);

    return { message: "Email berhasil diverifikasi." };
  }

  /**
   * Re-send the verification link. Always resolves with the same message so a
   * caller cannot tell whether the email exists or is already verified.
   */
  async resendVerification(
    input: ResendVerificationInput,
  ): Promise<{ message: string }> {
    const message =
      "Jika email terdaftar dan belum terverifikasi, tautan verifikasi telah dikirim.";
    const row = await userRepository.findByEmail(input.email.toLowerCase());
    if (!row || row.emailVerifiedAt) return { message };

    const latest = await emailVerificationRepository.findLatestByUser(row.id);
    if (
      latest &&
      Date.now() - latest.createdAt.getTime() <
        AuthService.VERIFICATION_RESEND_COOLDOWN_MS
    ) {
      return { message };
    }

    try {
      await this.sendVerificationLink(row);
    } catch (error) {
      console.warn("[auth] failed to send verification email", error);
    }

    return { message };
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
  ): Promise<AuthUser> {
    const row = await userRepository.update(userId, {
      name: input.name,
      phone: input.phone,
      city: input.city,
      bio: input.bio,
    });
    if (!row) throw new NotFoundError("Pengguna tidak ditemukan");
    return this.toAuthUser(row);
  }

  async getMe(userId: string): Promise<AuthUser> {
    const row = await userRepository.findById(userId);
    if (!row) throw new NotFoundError("Pengguna tidak ditemukan");
    return this.toAuthUser(row);
  }
}

export const authService = new AuthService();
