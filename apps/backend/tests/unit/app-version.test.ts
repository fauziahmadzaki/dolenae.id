import { afterEach, describe, expect, it } from "vitest";
import { AppConfig } from "../../src/config/AppConfig";
import { appVersionQuerySchema } from "../../src/schemas/app-version.schema";
import { AppVersionService } from "../../src/services/AppVersionService";

const ENV_KEYS = [
  "MOBILE_ANDROID_LATEST_VERSION",
  "MOBILE_ANDROID_LATEST_BUILD",
  "MOBILE_ANDROID_MIN_SUPPORTED_BUILD",
  "MOBILE_ANDROID_DOWNLOAD_URL",
  "MOBILE_ANDROID_RELEASE_NOTES",
  "DATABASE_URL",
  "APP_ENCRYPTION_KEY",
] as const;

const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
for (const key of ENV_KEYS) {
  originalEnv[key] = process.env[key];
}

function resetAppConfigCache(): void {
  (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
}

describe("AppVersionService & AppConfig mobile version env", () => {
  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
    resetAppConfigCache();
  });

  it("returns android defaults when no currentBuild is provided", () => {
    const service = new AppVersionService({
      mobileAndroidLatestVersion: "0.1.1",
      mobileAndroidLatestBuild: 2,
      mobileAndroidMinSupportedBuild: 1,
      mobileAndroidDownloadUrl: "",
      mobileAndroidReleaseNotes: "",
    });

    expect(service.getAppVersion({ platform: "android" })).toEqual({
      platform: "android",
      latestVersion: "0.1.1",
      latestBuild: 2,
      minSupportedBuild: 1,
      downloadUrl: null,
      releaseNotes: null,
      updateAvailable: false,
      forceUpdate: false,
    });
  });

  it("computes updateAvailable true/false based on currentBuild", () => {
    const service = new AppVersionService({
      mobileAndroidLatestVersion: "0.2.0",
      mobileAndroidLatestBuild: 5,
      mobileAndroidMinSupportedBuild: 2,
      mobileAndroidDownloadUrl: "https://dolenae.id/releases/dolenae-0.2.0.apk",
      mobileAndroidReleaseNotes: "  Perbaikan peta & performa.  ",
    });

    const older = service.getAppVersion({ platform: "android", currentBuild: 4 });
    expect(older.updateAvailable).toBe(true);
    expect(older.forceUpdate).toBe(false);
    expect(older.downloadUrl).toBe("https://dolenae.id/releases/dolenae-0.2.0.apk");
    expect(older.releaseNotes).toBe("Perbaikan peta & performa.");

    const current = service.getAppVersion({ platform: "android", currentBuild: 5 });
    expect(current.updateAvailable).toBe(false);
    expect(current.forceUpdate).toBe(false);
  });

  it("enforces soft-brick guard on forceUpdate when downloadUrl is empty or invalid", () => {
    const withUrl = new AppVersionService({
      mobileAndroidLatestVersion: "0.3.0",
      mobileAndroidLatestBuild: 6,
      mobileAndroidMinSupportedBuild: 4,
      mobileAndroidDownloadUrl: "https://dolenae.id/apk/v3.apk",
      mobileAndroidReleaseNotes: "",
    });
    expect(withUrl.getAppVersion({ platform: "android", currentBuild: 3 }).forceUpdate).toBe(true);

    const withoutUrl = new AppVersionService({
      mobileAndroidLatestVersion: "0.3.0",
      mobileAndroidLatestBuild: 6,
      mobileAndroidMinSupportedBuild: 4,
      mobileAndroidDownloadUrl: "",
      mobileAndroidReleaseNotes: "",
    });
    const result = withoutUrl.getAppVersion({ platform: "android", currentBuild: 3 });
    expect(result.updateAvailable).toBe(true);
    expect(result.downloadUrl).toBeNull();
    expect(result.forceUpdate).toBe(false);
  });

  it("returns neutral up-to-date metadata for ios", () => {
    const service = new AppVersionService({
      mobileAndroidLatestVersion: "0.9.9",
      mobileAndroidLatestBuild: 99,
      mobileAndroidMinSupportedBuild: 50,
      mobileAndroidDownloadUrl: "https://dolenae.id/apk/v9.apk",
      mobileAndroidReleaseNotes: "Android only",
    });

    expect(
      service.getAppVersion({ platform: "ios", currentBuild: 1, currentVersion: "0.1.0" }),
    ).toEqual({
      platform: "ios",
      latestVersion: "0.1.1",
      latestBuild: 2,
      minSupportedBuild: 1,
      downloadUrl: null,
      releaseNotes: null,
      updateAvailable: false,
      forceUpdate: false,
    });
  });

  it("validates appVersionQuerySchema and rejects invalid params", () => {
    expect(appVersionQuerySchema.parse({})).toEqual({ platform: "android" });
    expect(appVersionQuerySchema.parse({ platform: "android", currentBuild: "12" })).toEqual({
      platform: "android",
      currentBuild: 12,
    });

    for (const bad of ["0", "-1", "1.5", "", "abc"]) {
      expect(appVersionQuerySchema.safeParse({ currentBuild: bad }).success).toBe(false);
    }
    expect(appVersionQuerySchema.safeParse({ platform: "windows" }).success).toBe(false);
    expect(appVersionQuerySchema.safeParse({ currentVersion: "0.1" }).success).toBe(false);
  });

  it("rejects invalid MOBILE_ANDROID_DOWNLOAD_URL and minSupportedBuild > latestBuild in AppConfig.load()", () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://dolenae:dolenae@localhost:5432/dolenae";
    process.env.APP_ENCRYPTION_KEY = process.env.APP_ENCRYPTION_KEY || Buffer.alloc(32, 1).toString("base64");

    process.env.MOBILE_ANDROID_LATEST_BUILD = "2";
    process.env.MOBILE_ANDROID_MIN_SUPPORTED_BUILD = "3";
    resetAppConfigCache();
    expect(() => AppConfig.load()).toThrow(/MOBILE_ANDROID_MIN_SUPPORTED_BUILD/);

    process.env.MOBILE_ANDROID_MIN_SUPPORTED_BUILD = "1";
    for (const badUrl of [
      "http://example.com/app.apk",
      "https:example.com/app.apk",
      " https://example.com/app.apk ",
      "https://example.com\\app.apk",
      "https://user:pass@example.com/app.apk",
      "https://@example.com/app.apk",
      "https://example.com:0/app.apk",
      "https://example.com:65536/app.apk",
      "https://example.com:70000/app.apk",
      "https://example.com:/app.apk",
      "javascript:alert(1)",
      "file:///etc/passwd",
    ]) {
      process.env.MOBILE_ANDROID_DOWNLOAD_URL = badUrl;
      resetAppConfigCache();
      expect(() => AppConfig.load(), badUrl).toThrow(/MOBILE_ANDROID_DOWNLOAD_URL/);
    }

    process.env.MOBILE_ANDROID_DOWNLOAD_URL = "https://example.com:8443/app.apk";
    resetAppConfigCache();
    expect(AppConfig.load().mobileAndroidDownloadUrl).toBe(
      "https://example.com:8443/app.apk",
    );
  });
});
