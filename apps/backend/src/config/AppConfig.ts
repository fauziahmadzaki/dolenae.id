import { envSchema } from "../schemas/env.schema";
import type { Env } from "../types/env";

export class AppConfig {
  private static cached: AppConfig | null = null;

  private constructor(private readonly env: Env) {}

  static load(): AppConfig {
    if (AppConfig.cached) return AppConfig.cached;

    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      AppConfig.fail(
        "Invalid environment:",
        parsed.error.issues.map(
          (issue) => `${issue.path.join(".")}: ${issue.message}`,
        ),
      );
    }

    const env = parsed.data;
    const isVercel = Boolean(process.env.VERCEL);
    const storageIssues: string[] = [];

    if (isVercel && env.STORAGE_DRIVER === "local") {
      storageIssues.push(
        "STORAGE_DRIVER=local tidak didukung di Vercel karena filesystem bersifat read-only.",
      );
    }

    if (env.STORAGE_DRIVER === "vercel-blob" && (env.NODE_ENV === "production" || isVercel)) {
      if (!env.BLOB_READ_WRITE_TOKEN.trim()) {
        storageIssues.push("BLOB_READ_WRITE_TOKEN wajib diisi untuk vercel-blob.");
      }
      const rawBase = env.BLOB_PUBLIC_BASE_URL.trim();
      let validBase = false;
      if (rawBase) {
        try {
          const parsedBase = new URL(rawBase);
          validBase =
            parsedBase.protocol === "https:" &&
            parsedBase.username === "" &&
            parsedBase.password === "" &&
            parsedBase.port === "" &&
            (parsedBase.pathname === "/" || parsedBase.pathname === "") &&
            parsedBase.search === "" &&
            parsedBase.hash === "" &&
            /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.public\.blob\.vercel-storage\.com$/.test(
              parsedBase.hostname,
            ) &&
            (rawBase === parsedBase.origin || rawBase === `${parsedBase.origin}/`);
        } catch {
          validBase = false;
        }
      }
      if (!validBase) {
        storageIssues.push(
          "BLOB_PUBLIC_BASE_URL wajib berupa origin HTTPS kanonis store publik Vercel Blob tanpa kredensial, port, path, query, atau fragmen.",
        );
      }
    }

    if (storageIssues.length > 0) {
      AppConfig.fail("Invalid storage environment:", storageIssues);
    }

    if (env.NODE_ENV === "production") {
      const issues: string[] = [];
      if (
        env.JWT_SECRET.includes("dev-secret-change-me") ||
        env.JWT_SECRET.length < 32
      ) {
        issues.push(
          "JWT_SECRET harus diisi minimal 32 karakter dan bukan nilai default.",
        );
      }
      if (!env.CORS_ORIGIN.trim()) {
        issues.push("CORS_ORIGIN wajib diisi di production.");
      }
      if (
        env.STORAGE_DRIVER === "s3" &&
        env.S3_ACCESS_KEY_ID === "minioadmin" &&
        env.S3_SECRET_ACCESS_KEY === "minioadmin"
      ) {
        issues.push("Kredensial S3 default tidak boleh dipakai di production.");
      }
      if (issues.length > 0) AppConfig.fail("Invalid production environment:", issues);
    }

    if (
      env.NODE_ENV === "production" &&
      /^https?:\/\/(localhost|127\.0\.0\.1)/.test(env.APP_WEB_URL)
    ) {
      console.warn(
        "[env] APP_WEB_URL points to localhost; email links will be unreachable outside this machine.",
      );
    }

    const mobileIssues: string[] = [];
    if (env.MOBILE_ANDROID_MIN_SUPPORTED_BUILD > env.MOBILE_ANDROID_LATEST_BUILD) {
      mobileIssues.push(
        "MOBILE_ANDROID_MIN_SUPPORTED_BUILD tidak boleh lebih besar dari MOBILE_ANDROID_LATEST_BUILD.",
      );
    }
    if (
      env.MOBILE_ANDROID_DOWNLOAD_URL &&
      !AppConfig.isStrictHttpsUrl(env.MOBILE_ANDROID_DOWNLOAD_URL)
    ) {
      mobileIssues.push(
        "MOBILE_ANDROID_DOWNLOAD_URL harus berupa URL https:// yang valid tanpa kredensial atau spasi.",
      );
    }
    if (mobileIssues.length > 0) {
      AppConfig.fail("Invalid mobile version environment:", mobileIssues);
    }

    AppConfig.cached = new AppConfig(env);
    return AppConfig.cached;
  }

  static isStrictHttpsUrl(raw: string): boolean {
    if (
      !raw ||
      raw !== raw.trim() ||
      /[\s\u0000-\u001f\u007f\\]/.test(raw)
    ) {
      return false;
    }
    const authorityMatch = /^https:\/\/([^/?#]+)/i.exec(raw);
    if (!authorityMatch) {
      return false;
    }
    const authority = authorityMatch[1];
    if (!authority || authority.includes("@")) {
      return false;
    }
    const portMatch = /^(?:\[[^\]]+\]|[^:]+):(.*)$/.exec(authority);
    if (portMatch) {
      const portStr = portMatch[1];
      if (!portStr || !/^[1-9]\d{0,4}$/.test(portStr)) {
        return false;
      }
      const portNum = Number(portStr);
      if (portNum < 1 || portNum > 65535) {
        return false;
      }
    }
    try {
      const parsed = new URL(raw);
      if (
        parsed.protocol !== "https:" ||
        parsed.hostname.length === 0 ||
        parsed.username !== "" ||
        parsed.password !== ""
      ) {
        return false;
      }
      if (parsed.port !== "") {
        const parsedPort = Number(parsed.port);
        if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  private static fail(message: string, issues: string[]): never {
    console.error(message);
    for (const issue of issues) console.error(`  - ${issue}`);
    if (process.env.VERCEL || process.env.VITEST) {
      throw new Error(`${message} ${issues.join("; ")}`);
    }
    process.exit(1);
  }

  get nodeEnv(): Env["NODE_ENV"] {
    return this.env.NODE_ENV;
  }

  get isProduction(): boolean {
    return this.env.NODE_ENV === "production";
  }

  get port(): number {
    return this.env.PORT;
  }

  get databaseUrl(): string {
    return this.env.DATABASE_URL;
  }

  get corsOrigins(): string[] {
    const raw = this.env.CORS_ORIGIN.trim();
    if (!raw) return [];
    return raw.split(",").map((value) => value.trim()).filter(Boolean);
  }

  get jwtSecret(): string {
    return this.env.JWT_SECRET;
  }

  get jwtExpiresIn(): string {
    return this.env.JWT_EXPIRES_IN;
  }

  get appWebUrl(): string {
    return this.env.APP_WEB_URL;
  }

  get passwordResetTtlMinutes(): number {
    return this.env.PASSWORD_RESET_TTL_MINUTES;
  }

  get resendApiKey(): string {
    return this.env.RESEND_API_KEY;
  }

  get mailFrom(): string {
    return this.env.MAIL_FROM;
  }

  get mailReplyTo(): string {
    return this.env.MAIL_REPLY_TO;
  }

  get googleClientIds(): string[] {
    const seen = new Set<string>();
    for (const raw of [this.env.GOOGLE_CLIENT_ID, this.env.AUTH_GOOGLE_ID]) {
      for (const part of raw.split(",")) {
        const trimmed = part.trim();
        if (trimmed) seen.add(trimmed);
      }
    }
    return [...seen];
  }

  get googleClientId(): string {
    return this.googleClientIds[0] ?? "";
  }

  get storageDriver(): Env["STORAGE_DRIVER"] {
    return this.env.STORAGE_DRIVER;
  }

  get uploadDir(): string {
    return this.env.UPLOAD_DIR;
  }

  get publicApiUrl(): string {
    return this.env.PUBLIC_API_URL;
  }

  get blobReadWriteToken(): string {
    return this.env.BLOB_READ_WRITE_TOKEN;
  }

  get blobPublicBaseUrl(): string {
    return this.env.BLOB_PUBLIC_BASE_URL.trim().replace(/\/$/, "");
  }

  get s3Endpoint(): string {
    return this.env.S3_ENDPOINT;
  }

  get s3Region(): string {
    return this.env.S3_REGION;
  }

  get s3Bucket(): string {
    return this.env.S3_BUCKET;
  }

  get s3AccessKeyId(): string {
    return this.env.S3_ACCESS_KEY_ID;
  }

  get s3SecretAccessKey(): string {
    return this.env.S3_SECRET_ACCESS_KEY;
  }

  get s3PublicUrl(): string {
    return this.env.S3_PUBLIC_URL;
  }

  get s3ForcePathStyle(): boolean {
    return this.env.S3_FORCE_PATH_STYLE;
  }

  get maxUploadMb(): number {
    return this.env.MAX_UPLOAD_MB;
  }

  get geminiApiKey(): string {
    return this.env.GEMINI_API_KEY;
  }

  get googlePlacesApiKey(): string {
    return this.env.GOOGLE_PLACES_API_KEY ?? "";
  }

  get placesTimeoutMs(): number {
    return this.env.PLACES_TIMEOUT_MS;
  }

  get aiModel(): string {
    return this.env.AI_MODEL;
  }

  get aiTimeoutMs(): number {
    return this.env.AI_TIMEOUT_MS;
  }

  get aiDailyLimit(): number {
    return this.env.AI_DAILY_LIMIT;
  }

  get aiCacheTtlHours(): number {
    return this.env.AI_CACHE_TTL_HOURS;
  }

  get logLevel(): Env["LOG_LEVEL"] {
    return this.env.LOG_LEVEL;
  }

  get docsEnabled(): boolean {
    return this.env.DOCS_ENABLED;
  }

  get appEncryptionKey(): string {
    return this.env.APP_ENCRYPTION_KEY;
  }

  get mobileAndroidLatestVersion(): string {
    return this.env.MOBILE_ANDROID_LATEST_VERSION;
  }

  get mobileAndroidLatestBuild(): number {
    return this.env.MOBILE_ANDROID_LATEST_BUILD;
  }

  get mobileAndroidMinSupportedBuild(): number {
    return this.env.MOBILE_ANDROID_MIN_SUPPORTED_BUILD;
  }

  get mobileAndroidDownloadUrl(): string {
    return this.env.MOBILE_ANDROID_DOWNLOAD_URL;
  }

  get mobileAndroidReleaseNotes(): string {
    return this.env.MOBILE_ANDROID_RELEASE_NOTES;
  }
}
