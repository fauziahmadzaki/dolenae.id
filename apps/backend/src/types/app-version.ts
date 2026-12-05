import type { z } from "zod";
import type { appVersionQuerySchema } from "../schemas/app-version.schema";

export type AppVersionPlatform = "android" | "ios";

export type AppVersionQuery = z.infer<typeof appVersionQuerySchema>;

export interface AppVersionInfo {
  platform: AppVersionPlatform;
  latestVersion: string;
  latestBuild: number;
  minSupportedBuild: number;
  downloadUrl: string | null;
  releaseNotes: string | null;
  updateAvailable: boolean;
  forceUpdate: boolean;
}

export interface AppVersionConfigSnapshot {
  mobileAndroidLatestVersion: string;
  mobileAndroidLatestBuild: number;
  mobileAndroidMinSupportedBuild: number;
  mobileAndroidDownloadUrl: string;
  mobileAndroidReleaseNotes: string;
}
