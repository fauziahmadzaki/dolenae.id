import { AppConfig } from "../config/AppConfig";
import type {
  AppVersionConfigSnapshot,
  AppVersionInfo,
  AppVersionQuery,
} from "../types/app-version";

export class AppVersionService {
  constructor(private readonly config?: AppVersionConfigSnapshot) {}

  getAppVersion(query: AppVersionQuery): AppVersionInfo {
    if (query.platform === "ios") {
      return {
        platform: "ios",
        latestVersion: "0.1.1",
        latestBuild: 2,
        minSupportedBuild: 1,
        downloadUrl: null,
        releaseNotes: null,
        updateAvailable: false,
        forceUpdate: false,
      };
    }

    const cfg = this.config ?? AppConfig.load();
    const rawUrl = cfg.mobileAndroidDownloadUrl;
    const downloadUrl = AppConfig.isStrictHttpsUrl(rawUrl) ? rawUrl : null;
    const releaseNotes = cfg.mobileAndroidReleaseNotes.trim() || null;

    const currentBuild = query.currentBuild;
    const updateAvailable =
      currentBuild !== undefined && cfg.mobileAndroidLatestBuild > currentBuild;
    const forceUpdate =
      currentBuild !== undefined &&
      cfg.mobileAndroidMinSupportedBuild > currentBuild &&
      downloadUrl !== null;

    return {
      platform: "android",
      latestVersion: cfg.mobileAndroidLatestVersion,
      latestBuild: cfg.mobileAndroidLatestBuild,
      minSupportedBuild: cfg.mobileAndroidMinSupportedBuild,
      downloadUrl,
      releaseNotes,
      updateAvailable,
      forceUpdate,
    };
  }
}

export const appVersionService = new AppVersionService();
