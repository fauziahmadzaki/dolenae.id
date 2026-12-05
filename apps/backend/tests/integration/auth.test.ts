import { OAuth2Client } from "google-auth-library";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** In-memory store shared with the mocked repositories. */
const store = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  resetTokens: new Map<string, Record<string, unknown>>(),
  verifyTokens: new Map<string, Record<string, unknown>>(),
}));

vi.mock("../../src/db/DatabaseClient", () => ({
  database: {
    getDb: vi.fn(),
    getPool: vi.fn(),
    ping: vi.fn().mockResolvedValue(true),
    close: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../../src/repositories/UserRepository", () => ({
  userRepository: {
    findByEmail: vi.fn(async (email: string) =>
      [...store.users.values()].find((u) => u.email === email),
    ),
    findById: vi.fn(async (id: string) => store.users.get(id)),
    findByGoogleId: vi.fn(async (googleId: string) =>
      [...store.users.values()].find((u) => u.googleId === googleId),
    ),
    create: vi.fn(async (data: Record<string, unknown>) => {
      const id = `user-${store.users.size + 1}`;
      const now = new Date();
      const row = {
        id,
        passwordHash: null,
        role: "wisatawan",
        provider: "local",
        googleId: null,
        avatarUrl: null,
        emailVerifiedAt: null,
        lastLoginAt: null,
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      store.users.set(id, row);
      return row;
    }),
    update: vi.fn(async (id: string, patch: Record<string, unknown>) => {
      const row = { ...store.users.get(id), ...patch, updatedAt: new Date() };
      store.users.set(id, row);
      return row;
    }),
    touchLastLogin: vi.fn(async (id: string) => {
      const row = store.users.get(id);
      if (row) row.lastLoginAt = new Date();
    }),
    findOrCreateGoogleUser: vi.fn(
      async (input: {
        googleId: string;
        email: string;
        name: string;
        avatarUrl: string | null;
      }) => {
        const byGoogleId = [...store.users.values()].find(
          (u) => u.googleId === input.googleId,
        );
        if (byGoogleId) {
          const now = new Date();
          byGoogleId.lastLoginAt = now;
          byGoogleId.updatedAt = now;
          return { status: "ok", user: byGoogleId };
        }
        const byEmail = [...store.users.values()].find(
          (u) => u.email === input.email,
        );
        if (byEmail) {
          return {
            status: "conflict",
            reason: byEmail.googleId
              ? "google_subject_mismatch"
              : "local_account_exists",
          };
        }
        const id = `user-${store.users.size + 1}`;
        const now = new Date();
        const row = {
          id,
          passwordHash: null,
          role: "wisatawan",
          provider: "google",
          googleId: input.googleId,
          avatarUrl: input.avatarUrl,
          emailVerifiedAt: now,
          lastLoginAt: now,
          name: input.name,
          email: input.email,
          createdAt: now,
          updatedAt: now,
        };
        store.users.set(id, row);
        return { status: "ok", user: row };
      },
    ),
  },
}));

vi.mock("../../src/repositories/PasswordResetRepository", () => ({
  passwordResetRepository: {
    create: vi.fn(async (data: Record<string, unknown>) => {
      const row = {
        id: `token-${store.resetTokens.size + 1}`,
        usedAt: null,
        createdAt: new Date(),
        ...data,
      };
      store.resetTokens.set(String(row.tokenHash), row);
      return row;
    }),
    findValidByHash: vi.fn(async (tokenHash: string) => {
      const row = store.resetTokens.get(tokenHash);
      if (!row || row.usedAt) return undefined;
      if ((row.expiresAt as Date).getTime() <= Date.now()) return undefined;
      return row;
    }),
    markUsed: vi.fn(async (id: string) => {
      for (const row of store.resetTokens.values()) {
        if (row.id === id) row.usedAt = new Date();
      }
    }),
  },
}));

vi.mock("../../src/repositories/EmailVerificationRepository", () => ({
  emailVerificationRepository: {
    create: vi.fn(async (data: Record<string, unknown>) => {
      const row = {
        id: `verify-${store.verifyTokens.size + 1}`,
        usedAt: null,
        createdAt: new Date(),
        ...data,
      };
      store.verifyTokens.set(String(row.tokenHash), row);
      return row;
    }),
    findByHash: vi.fn(async (tokenHash: string) =>
      store.verifyTokens.get(tokenHash),
    ),
    findLatestByUser: vi.fn(async (userId: string) =>
      [...store.verifyTokens.values()]
        .filter((row) => row.userId === userId)
        .sort(
          (a, b) =>
            (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime(),
        )[0],
    ),
    invalidateForUser: vi.fn(async (userId: string) => {
      for (const row of store.verifyTokens.values()) {
        if (row.userId === userId && !row.usedAt) row.usedAt = new Date();
      }
    }),
  },
}));

vi.mock("../../src/services/EmailService", () => ({
  emailService: {
    sendPasswordResetEmail: vi.fn(async () => undefined),
    sendVerificationEmail: vi.fn(async () => undefined),
  },
}));

import { AppConfig } from "../../src/config/AppConfig";
import { createApp } from "../../src/app";
import { emailService } from "../../src/services/EmailService";

const { sendPasswordResetEmail, sendVerificationEmail } = emailService;

const app = createApp();

const initialGoogleClientId = process.env.GOOGLE_CLIENT_ID;
const initialAuthGoogleId = process.env.AUTH_GOOGLE_ID;

function resetConfigCache() {
  (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
}

afterEach(() => {
  if (initialGoogleClientId === undefined) {
    delete process.env.GOOGLE_CLIENT_ID;
  } else {
    process.env.GOOGLE_CLIENT_ID = initialGoogleClientId;
  }
  if (initialAuthGoogleId === undefined) {
    delete process.env.AUTH_GOOGLE_ID;
  } else {
    process.env.AUTH_GOOGLE_ID = initialAuthGoogleId;
  }
  resetConfigCache();
  vi.restoreAllMocks();
});

const credentials = {
  name: "Adi Achya",
  email: "adi@dolenae.id",
  password: "rahasia123",
};

async function registerUser() {
  return request(app).post("/api/auth/register").send(credentials);
}

beforeEach(() => {
  store.users.clear();
  store.resetTokens.clear();
  store.verifyTokens.clear();
  vi.clearAllMocks();
});

describe("auth api", () => {
  it("POST /api/auth/register creates an account and returns a token", async () => {
    const res = await registerUser();
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user).toMatchObject({
      name: credentials.name,
      email: credentials.email,
      role: "wisatawan",
      provider: "local",
    });
    expect(res.body.data.user).not.toHaveProperty("passwordHash");
  });

  it("POST /api/auth/register rejects a duplicate email", async () => {
    await registerUser();
    const res = await registerUser();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("POST /api/auth/register validates the payload", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ name: "A", email: "bukan-email", password: "pendek" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("POST /api/auth/register sends a verification email", async () => {
    const res = await registerUser();
    expect(res.status).toBe(201);
    expect(res.body.data.user.emailVerifiedAt).toBeNull();

    const call = vi.mocked(sendVerificationEmail).mock.calls[0];
    expect(call).toBeDefined();
    const verifyUrl = new URL(call![1]);
    expect(verifyUrl.pathname).toBe("/auth/verify-email");
    expect(verifyUrl.searchParams.get("token")).toBeTruthy();
  });

  it("POST /api/auth/verify-email marks the account verified (idempotent)", async () => {
    await registerUser();
    const call = vi.mocked(sendVerificationEmail).mock.calls[0];
    const token = new URL(call![1]).searchParams.get("token");

    const first = await request(app)
      .post("/api/auth/verify-email")
      .send({ token });
    expect(first.status).toBe(200);

    const second = await request(app)
      .post("/api/auth/verify-email")
      .send({ token });
    expect(second.status).toBe(200);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: credentials.email, password: credentials.password });
    expect(login.body.data.user.emailVerifiedAt).toEqual(expect.any(String));
  });

  it("POST /api/auth/verify-email rejects an unknown token", async () => {
    const res = await request(app)
      .post("/api/auth/verify-email")
      .send({ token: "tidak-ada" });
    expect(res.status).toBe(400);
  });

  it("POST /api/auth/resend-verification always answers generically", async () => {
    const res = await request(app)
      .post("/api/auth/resend-verification")
      .send({ email: "tidak-terdaftar@example.com" });
    expect(res.status).toBe(200);
    expect(res.body.data.message).toEqual(expect.any(String));
  });

  it("POST /api/auth/login returns a token for valid credentials", async () => {
    await registerUser();
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: credentials.email, password: credentials.password });
    expect(res.status).toBe(200);
    expect(res.body.data.token).toEqual(expect.any(String));
  });

  it("POST /api/auth/login rejects a wrong password", async () => {
    await registerUser();
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: credentials.email, password: "salah-sekali" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("GET /api/auth/me requires a token", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("GET /api/auth/me returns the current user", async () => {
    const { body } = await registerUser();
    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${body.data.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(credentials.email);
  });

  it("supports the forgot-password â†’ reset-password flow", async () => {
    await registerUser();

    const forgot = await request(app)
      .post("/api/auth/forgot-password")
      .send({ email: credentials.email });
    expect(forgot.status).toBe(200);

    const call = vi.mocked(sendPasswordResetEmail).mock.calls[0];
    expect(call).toBeDefined();
    const resetUrl = new URL(call![1]);
    const token = resetUrl.searchParams.get("token");
    expect(token).toBeTruthy();

    const reset = await request(app)
      .post("/api/auth/reset-password")
      .send({ token, password: "password-baru" });
    expect(reset.status).toBe(200);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: credentials.email, password: "password-baru" });
    expect(login.status).toBe(200);
  });

  it("POST /api/auth/reset-password rejects an invalid token", async () => {
    const res = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: "tidak-ada", password: "password-baru" });
    expect(res.status).toBe(400);
  });

  describe("POST /api/auth/google", () => {
    it("accepts ID tokens for both GOOGLE_CLIENT_ID and AUTH_GOOGLE_ID, validates audience strictly, and updates lastLoginAt", async () => {
      process.env.GOOGLE_CLIENT_ID = "client-a";
      process.env.AUTH_GOOGLE_ID = "client-b, client-a";
      resetConfigCache();

      const tokenAudiences: Record<string, string> = {
        "id-token-a": "client-a",
        "id-token-b": "client-b",
        "id-token-foreign": "client-foreign",
      };

      const verifySpy = vi
        .spyOn(OAuth2Client.prototype, "verifyIdToken")
        .mockImplementation((async (opts: { idToken: string; audience: string | string[] }) => {
          const allowed = Array.isArray(opts.audience) ? opts.audience : [opts.audience];
          const aud = tokenAudiences[opts.idToken];
          if (!aud || !allowed.includes(aud)) {
            throw new Error("Wrong recipient, payload audience != requiredAudience");
          }
          return {
            getPayload: () => ({
              sub: "google-sub-1",
              email: "guser@dolenae.id",
              email_verified: true,
              name: "Google User",
              picture: "https://example.com/avatar.png",
            }),
          };
        }) as never);

      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
        const first = await request(app)
          .post("/api/auth/google")
          .send({ idToken: "id-token-a" });
        expect(first.status).toBe(200);
        expect(first.body.data.token).toEqual(expect.any(String));
        expect(first.body.data.user.email).toBe("guser@dolenae.id");
        expect(verifySpy).toHaveBeenCalledWith({
          idToken: "id-token-a",
          audience: ["client-a", "client-b"],
        });

        const createdUser = [...store.users.values()].find(
          (u) => u.email === "guser@dolenae.id",
        );
        expect(createdUser?.lastLoginAt).toBeInstanceOf(Date);
        const firstLoginAt = (createdUser?.lastLoginAt as Date).getTime();

        vi.setSystemTime(new Date("2026-01-01T00:01:00.000Z"));
        const second = await request(app)
          .post("/api/auth/google")
          .send({ idToken: "id-token-b" });
        expect(second.status).toBe(200);
        expect((createdUser?.lastLoginAt as Date).getTime()).toBeGreaterThan(
          firstLoginAt,
        );

        const foreign = await request(app)
          .post("/api/auth/google")
          .send({ idToken: "id-token-foreign" });
        expect(foreign.status).toBe(401);
      } finally {
        vi.useRealTimers();
      }
    });

    it("rejects with 401 when verifyIdToken fails", async () => {
      process.env.GOOGLE_CLIENT_ID = "client-a";
      process.env.AUTH_GOOGLE_ID = "";
      resetConfigCache();

      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockRejectedValue(
        new Error("Wrong number of segments in token"),
      );

      const res = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "bad-token" });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    });

    it("rejects with 401 when email_verified is false or absent", async () => {
      process.env.GOOGLE_CLIENT_ID = "client-a";
      process.env.AUTH_GOOGLE_ID = "";
      resetConfigCache();

      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
        getPayload: () => ({
          sub: "google-sub-2",
          email: "unverified@dolenae.id",
          email_verified: false,
          name: "Unverified",
        }),
      } as never);

      const resFalse = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "unverified-token" });
      expect(resFalse.status).toBe(401);
      expect(resFalse.body.error.code).toBe("UNAUTHORIZED");

      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
        getPayload: () => ({
          sub: "google-sub-3",
          email: "absent-claim@dolenae.id",
          name: "Absent Claim",
        }),
      } as never);

      const resAbsent = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "absent-claim-token" });
      expect(resAbsent.status).toBe(401);
      expect(resAbsent.body.error.code).toBe("UNAUTHORIZED");
    });

    it("rejects with 409 on google_subject_mismatch and local_account_exists", async () => {
      process.env.GOOGLE_CLIENT_ID = "client-a";
      process.env.AUTH_GOOGLE_ID = "";
      resetConfigCache();

      // 1. Akun lokal dengan email sama -> local_account_exists (409)
      await registerUser();
      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
        getPayload: () => ({
          sub: "google-sub-local-conflict",
          email: credentials.email,
          email_verified: true,
          name: "Adi",
        }),
      } as never);
      const localConflict = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "tok-local-conflict" });
      expect(localConflict.status).toBe(409);
      expect(localConflict.body.error.code).toBe("CONFLICT");

      // 2. Akun Google sudah terikat sub-A, lalu sub-B memakai email sama -> google_subject_mismatch (409)
      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
        getPayload: () => ({
          sub: "sub-A",
          email: "bound@dolenae.id",
          email_verified: true,
          name: "Bound User",
        }),
      } as never);
      const created = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "tok-sub-a" });
      expect(created.status).toBe(200);

      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
        getPayload: () => ({
          sub: "sub-B",
          email: "bound@dolenae.id",
          email_verified: true,
          name: "Bound User B",
        }),
      } as never);
      const mismatch = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "tok-sub-b" });
      expect(mismatch.status).toBe(409);
      expect(mismatch.body.error.code).toBe("CONFLICT");
    });

    it("creates only 1 user idempotently on concurrent Google logins", async () => {
      process.env.GOOGLE_CLIENT_ID = "client-a";
      process.env.AUTH_GOOGLE_ID = "";
      resetConfigCache();

      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValue({
        getPayload: () => ({
          sub: "concurrent-sub",
          email: "parallel@dolenae.id",
          email_verified: true,
          name: "Parallel User",
        }),
      } as never);

      const [r1, r2] = await Promise.all([
        request(app).post("/api/auth/google").send({ idToken: "tok-p1" }),
        request(app).post("/api/auth/google").send({ idToken: "tok-p2" }),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const matchingUsers = [...store.users.values()].filter(
        (u) => u.email === "parallel@dolenae.id",
      );
      expect(matchingUsers).toHaveLength(1);
    });

    it("returns 401 without issuing JWT when findOrCreateGoogleUser returns missing", async () => {
      process.env.GOOGLE_CLIENT_ID = "client-a";
      process.env.AUTH_GOOGLE_ID = "";
      resetConfigCache();

      vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
        getPayload: () => ({
          sub: "deleted-sub",
          email: "deleted@dolenae.id",
          email_verified: true,
          name: "Deleted User",
        }),
      } as never);

      const { userRepository } = await import(
        "../../src/repositories/UserRepository"
      );
      vi.mocked(userRepository.findOrCreateGoogleUser).mockResolvedValueOnce({
        status: "missing",
      });

      const res = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "tok-missing" });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
      expect(res.body.data).toBeUndefined();
    });

    it("returns 500 when both GOOGLE_CLIENT_ID and AUTH_GOOGLE_ID are empty", async () => {
      process.env.GOOGLE_CLIENT_ID = "";
      process.env.AUTH_GOOGLE_ID = "";
      resetConfigCache();

      const res = await request(app)
        .post("/api/auth/google")
        .send({ idToken: "any-token" });
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe("INTERNAL_ERROR");
    });
  });
});
