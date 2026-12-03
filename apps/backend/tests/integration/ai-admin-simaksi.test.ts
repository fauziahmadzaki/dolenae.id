import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/DatabaseClient", () => ({
  database: {
    getDb: vi.fn(),
    getPool: vi.fn(),
    ping: vi.fn().mockResolvedValue(true),
    close: vi.fn().mockResolvedValue(undefined),
  },
}));

import { createApp } from "../../src/app";
import { settingsService } from "../../src/services/SettingsService";
import { signAccessToken } from "../../src/utils/jwt";

describe("Admin AI SIMAKSI Extraction (/api/admin/ai/extract-simaksi)", () => {
  const app = createApp();
  let adminToken: string;
  let rateLimitAdminToken: string;
  let userToken: string;

  beforeAll(async () => {
    adminToken = await signAccessToken({
      sub: "aaaaaaaa-1111-4111-a111-111111111111",
      email: "admin-simaksi@dolenae.id",
      role: "admin",
    });
    rateLimitAdminToken = await signAccessToken({
      sub: "bbbbbbbb-2222-4222-a222-222222222222",
      email: "admin-ratelimit@dolenae.id",
      role: "admin",
    });
    userToken = await signAccessToken({
      sub: "cccccccc-3333-4333-a333-333333333333",
      email: "wisatawan@dolenae.id",
      role: "wisatawan",
    });
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValue({
      apiKey: "AIzaSyTestKey12345678901234567890",
      model: "gemini-3.5-flash-lite",
    });
  });

  it("requires auth and admin role", async () => {
    const noAuth = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .send({ text: "SIMAKSI Merbabu" });
    expect(noAuth.status).toBe(401);

    const asUser = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .auth(userToken, { type: "bearer" })
      .send({ text: "SIMAKSI Merbabu" });
    expect(asUser.status).toBe(403);
  });

  it("returns 422 when neither file nor text is provided", async () => {
    const res = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .auth(adminToken, { type: "bearer" })
      .send({});
    expect(res.status).toBe(422);
  });

  it("extracts SIMAKSI draft from JSON text without writing to DB", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      required: true,
                      url: "https://booking.tngunungmerbabu.org/",
                      provider: "BTNGMb",
                      feeWeekday: 20000,
                      feeWeekend: 30000,
                      quotaInfo: "1000 pendaki/hari",
                      requirements: ["KTP", "Surat sehat"],
                      notes: null,
                      confidence: "high",
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const res = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .auth(adminToken, { type: "bearer" })
      .send({
        text: "Surat edaran BTNGMb: wajib daftar di https://booking.tngunungmerbabu.org/",
        destinationName: "Gunung Merbabu",
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.extracted).toMatchObject({
      required: true,
      url: "https://booking.tngunungmerbabu.org/",
      provider: "BTNGMb",
      feeWeekday: 20000,
      feeWeekend: 30000,
    });
  });

  it("accepts multipart PDF upload", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      required: true,
                      url: "https://booking.bromotenggersemeru.org/",
                      provider: "BBTNBTS",
                      feeWeekday: 29000,
                      feeWeekend: 34000,
                      quotaInfo: "Kuota online",
                      requirements: ["KTP"],
                      notes: null,
                      confidence: "medium",
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const res = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .auth(adminToken, { type: "bearer" })
      .field("destinationName", "Gunung Bromo")
      .attach("file", Buffer.from("%PDF-1.4\n%bromo\n"), {
        filename: "bromo.pdf",
        contentType: "application/pdf",
      });

    expect(res.status).toBe(200);
    expect(res.body.data.extracted.provider).toBe("BBTNBTS");
  });

  it("enforces per-admin rate limit (10/min)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      required: false,
                      url: null,
                      provider: null,
                      feeWeekday: null,
                      feeWeekend: null,
                      quotaInfo: null,
                      requirements: [],
                      notes: null,
                      confidence: "low",
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    for (let i = 0; i < 10; i++) {
      const okRes = await request(app)
        .post("/api/admin/ai/extract-simaksi")
        .auth(rateLimitAdminToken, { type: "bearer" })
        .send({ text: `Edaran ke-${i}` });
      expect(okRes.status).toBe(200);
    }

    const limitedRes = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .auth(rateLimitAdminToken, { type: "bearer" })
      .send({ text: "Edaran ke-11" });
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.error.code).toBe("AI_EXTRACT_RATE_LIMITED");

    const multipartWhileLimited = await request(app)
      .post("/api/admin/ai/extract-simaksi")
      .auth(rateLimitAdminToken, { type: "bearer" })
      .set("content-type", "multipart/form-data")
      .send("raw-body-without-boundary");
    expect(multipartWhileLimited.status).toBe(429);
    expect(multipartWhileLimited.body.error.code).toBe("AI_EXTRACT_RATE_LIMITED");
  });
});
