import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("./package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Fallback to default version if package.json cannot be read.
  }
  return "0.1.0";
}

const appVersion = readPackageVersion();
const appBuildId =
  process.env.VERCEL_DEPLOYMENT_ID?.trim() ||
  process.env.VERCEL_GIT_COMMIT_SHA?.trim().slice(0, 12) ||
  process.env.NEXT_PUBLIC_APP_BUILD_ID?.trim() ||
  `local-${Date.now().toString(36)}`;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_APP_BUILD_ID: appBuildId,
  },
  experimental: {
    agentUpgrade: "security",
  },
  agentRules: false,
};

export default nextConfig;
