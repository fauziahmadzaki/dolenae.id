import request from "supertest";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/DatabaseClient", () => ({
  database: {
    getDb: vi.fn(),
    getPool: vi.fn(),
    ping: vi.fn().mockResolvedValue(true),
    close: vi.fn().mockResolvedValue(undefined),
  },
}));

import { createApp } from "../../src/app";

describe("GET /api/app-version", () => {
  const app = createApp();

  it("returns 200 with Cache-Control: no-store and default android metadata", async () => {
    const res = await request(app).get("/api/app-version");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      platform: "android",
      latestVersion: "0.1.1",
      latestBuild: 2,
      minSupportedBuild: 1,
      updateAvailable: false,
      forceUpdate: false,
    });
  });

  it("reports updateAvailable=true when currentBuild is below latestBuild", async () => {
    const res = await request(app).get("/api/app-version?platform=android&currentBuild=1&currentVersion=0.1.0");
    expect(res.status).toBe(200);
    expect(res.body.data.updateAvailable).toBe(true);
    expect(res.body.data.forceUpdate).toBe(false);
  });

  it("returns neutral up-to-date metadata for ios", async () => {
    const res = await request(app).get("/api/app-version?platform=ios&currentBuild=1");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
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

  it("rejects invalid query params with 422 VALIDATION_ERROR", async () => {
    for (const query of [
      "currentBuild=0",
      "currentBuild=abc",
      "platform=windows",
    ]) {
      const res = await request(app).get(`/api/app-version?${query}`);
      expect(res.status, query).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
  });
});
