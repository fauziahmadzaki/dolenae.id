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
import { categoryRepository } from "../../src/repositories/CategoryRepository";
import { destinationRepository } from "../../src/repositories/DestinationRepository";
import { facilityRepository } from "../../src/repositories/FacilityRepository";
import { signAccessToken } from "../../src/utils/jwt";

describe("Destination CRUD API (/api/destinations)", () => {
  const app = createApp();
  let adminToken: string;
  let userToken: string;

  beforeAll(async () => {
    // Detail & list read published-facility counts; DB is mocked in this suite.
    vi.spyOn(facilityRepository, "countPublishedTypes").mockResolvedValue([]);
    vi.spyOn(
      facilityRepository,
      "countPublishedTypesByDestinations",
    ).mockResolvedValue([]);
    adminToken = await signAccessToken({
      sub: "87654321-4321-4321-a321-1234567890ab",
      email: "admin@dolenae.id",
      role: "admin",
    });
    userToken = await signAccessToken({
      sub: "12345678-1234-4234-a234-1234567890ab",
      email: "wisatawan@dolenae.id",
      role: "wisatawan",
    });
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    // Restored by the line above; re-apply for detail & list reads (DB is mocked).
    vi.spyOn(facilityRepository, "countPublishedTypes").mockResolvedValue([]);
    vi.spyOn(
      facilityRepository,
      "countPublishedTypesByDestinations",
    ).mockResolvedValue([]);
  });

  const categoryId = "11111111-1111-4111-a111-111111111111";
  const mockDestination = {
    id: "22222222-2222-4222-a222-222222222222",
    name: "Gunung Bromo",
    slug: "gunung-bromo",
    tagline: "Sunrise terbaik Jawa Timur",
    description: "Deskripsi Bromo.",
    difficulty: "menengah" as const,
    bestSeason: ["Apr-Okt"],
    tags: ["sunrise"],
    province: "Jawa Timur",
    regency: "Probolinggo",
    district: "Sukapura",
    latitude: "-7.9425",
    longitude: "112.9530",
    accessPoint: "Cemoro Lawang",
    accessDescription: "Jalan aspal sampai basecamp.",
    accessTransport: ["Jeep", "Motor"],
    accessDuration: "4 jam",
    accessDistanceKm: "140.5",
    facilities: ["Toilet", "Warung"],
    entryFee: 29000,
    elevationMeters: 2329,
    images: ["https://cdn.dolenae.id/bromo.jpg"],
    guideRequired: false,
    status: "draft" as const,
    verified: false,
    createdAt: new Date("2026-10-10T00:00:00Z"),
    updatedAt: new Date("2026-10-10T00:00:00Z"),
  };

  const mockCategory = {
    id: categoryId,
    name: "Gunung",
    slug: "gunung",
    type: "terrain" as const,
    icon: "lucide:mountain",
    description: null,
    createdAt: new Date("2026-10-10T00:00:00Z"),
    updatedAt: new Date("2026-10-10T00:00:00Z"),
  };

  const activityCategoryId = "33333333-3333-4333-a333-333333333333";
  const mockActivityCategory = {
    id: activityCategoryId,
    name: "Hiking",
    slug: "hiking",
    type: "activity" as const,
    icon: "lucide:footprints",
    description: null,
    createdAt: new Date("2026-10-10T00:00:00Z"),
    updatedAt: new Date("2026-10-10T00:00:00Z"),
  };

  describe("GET /api/destinations", () => {
    it("returns a paginated public list with category links", async () => {
      vi.spyOn(destinationRepository, "list").mockResolvedValueOnce({
        items: [{ ...mockDestination, status: "published" }],
        total: 1,
      });
      vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValueOnce([
        { destinationId: mockDestination.id, categoryId },
        { destinationId: mockDestination.id, categoryId: activityCategoryId },
      ]);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValueOnce([
        mockCategory,
        mockActivityCategory,
      ]);

      const res = await request(app).get("/api/destinations?page=1&limit=10");
      expect(res.status).toBe(200);
      expect(res.body.data[0]).toMatchObject({
        id: mockDestination.id,
        slug: "gunung-bromo",
        categoryIds: [categoryId, activityCategoryId],
        terrain: ["Gunung"],
        activities: ["Hiking"],
      });
      expect(res.body.data[0].location).toMatchObject({
        province: "Jawa Timur",
        latitude: -7.9425,
        longitude: 112.953,
      });
      expect(res.body.data[0].access.distanceKm).toBe(140.5);
      expect(res.body.meta).toMatchObject({ page: 1, limit: 10, total: 1 });
    });

    it("maps published facility counts per destination on GET /api/destinations", async () => {
      vi.spyOn(destinationRepository, "list").mockResolvedValueOnce({
        items: [{ ...mockDestination, status: "published" }],
        total: 1,
      });
      vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValueOnce(
        [{ destinationId: mockDestination.id, categoryId }],
      );
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValueOnce([
        mockCategory,
      ]);
      vi.spyOn(
        facilityRepository,
        "countPublishedTypesByDestinations",
      ).mockResolvedValueOnce([
        { destinationId: mockDestination.id, type: "warung", total: 2 },
        { destinationId: mockDestination.id, type: "parkir", total: 1 },
        { destinationId: mockDestination.id, type: "jeep", total: 1 },
        { destinationId: mockDestination.id, type: "unknown", total: 3 },
      ]);

      const res = await request(app).get("/api/destinations?page=1&limit=10");
      expect(res.status).toBe(200);
      expect(res.body.data[0].facilities).toEqual({
        Warung: 2,
        Parkir: 1,
        Jeep: 1,
      });
    });

    it.each(["", "?status=draft", "?status=archived"])(
      "restricts anonymous list %s to published destinations",
      async (query) => {
        const list = vi.spyOn(destinationRepository, "list").mockImplementation(async (options) => {
          const rows = [mockDestination, { ...mockDestination, status: "published" as const }];
          const items = rows.filter((row) => !options.status || row.status === options.status);
          return { items, total: items.length };
        });
        vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValue([]);

        const res = await request(app).get(`/api/destinations${query}`);
        expect(res.status).toBe(200);
        expect(res.body.data.map((row: { status: string }) => row.status)).toEqual(["published"]);
        expect(res.body.meta.total).toBe(1);
        expect(list).toHaveBeenCalledWith(expect.objectContaining({ status: "published" }));
      },
    );

    it.each([undefined, "draft", "archived"])("preserves admin list status %s", async (status) => {
      const list = vi.spyOn(destinationRepository, "list").mockResolvedValue({ items: [{ ...mockDestination, status: status ?? "draft" }], total: 1 });
      vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValue([]);
      const res = await request(app)
        .get(`/api/destinations${status ? `?status=${status}` : ""}`)
        .auth(adminToken, { type: "bearer" });
      expect(res.status).toBe(200);
      expect(res.body.data[0].status).toBe(status ?? "draft");
      expect(list).toHaveBeenCalledWith(expect.objectContaining({ status }));
    });

    it.each(["", "?status=draft", "?status=archived"])("restricts non-admin list %s to published", async (query) => {
      const list = vi.spyOn(destinationRepository, "list").mockResolvedValue({ items: [], total: 0 });
      vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValue([]);
      const res = await request(app).get(`/api/destinations${query}`).auth(userToken, { type: "bearer" });
      expect(res.status).toBe(200);
      expect(list).toHaveBeenCalledWith(expect.objectContaining({ status: "published" }));
    });

    it("passes filters to the repository", async () => {
      const list = vi
        .spyOn(destinationRepository, "list")
        .mockResolvedValueOnce({ items: [], total: 0 });
      vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValueOnce([]);

      const res = await request(app).get(
        `/api/destinations?difficulty=menengah&status=published&categoryId=${categoryId}`,
      );
      expect(res.status).toBe(200);
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({
          difficulty: "menengah",
          status: "published",
          categoryId,
        }),
      );
    });
  });

  describe("GET /api/destinations/:id", () => {
    it.each(["draft", "archived", "published"] as const)("allows admin to read %s detail", async (status) => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValue({ ...mockDestination, status });
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([categoryId]);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValue([mockCategory]);
      const res = await request(app).get(`/api/destinations/${mockDestination.id}`).auth(adminToken, { type: "bearer" });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: mockDestination.id, status, categoryIds: [categoryId] });
      expect(res.body.data.categories[0].id).toBe(categoryId);
    });

    it("allows anonymous and non-admin readers to read published detail", async () => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValue({ ...mockDestination, status: "published" });
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([]);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValue([]);
      for (const token of [undefined, userToken]) {
        const req = request(app).get(`/api/destinations/${mockDestination.id}`);
        if (token) req.auth(token, { type: "bearer" });
        const res = await req;
        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe("published");
      }
    });

    it("returns 404 for missing detail", async () => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValue(undefined);
      const res = await request(app).get(`/api/destinations/${mockDestination.id}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });
    it.each(["draft", "archived"] as const)("hides %s detail from anonymous and non-admin readers", async (status) => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValue({ ...mockDestination, status });
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([]);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValue([]);
      for (const token of [undefined, userToken]) {
        const req = request(app).get(`/api/destinations/${mockDestination.id}`);
        if (token) req.auth(token, { type: "bearer" });
        const res = await req;
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("NOT_FOUND");
        expect(res.body.data).toBeUndefined();
      }
    });
  });

  describe("read authorization", () => {
    it("rejects malformed credentials instead of treating them as anonymous or admin", async () => {
      const list = vi.spyOn(destinationRepository, "list").mockResolvedValue({ items: [], total: 0 });
      const find = vi.spyOn(destinationRepository, "findById").mockResolvedValue(mockDestination);
      vi.spyOn(destinationRepository, "findCategoryLinks").mockResolvedValue([]);
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([]);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValue([]);
      for (const header of ["", "Basic abc", "Bearer invalid", `Bearer ${adminToken} extra`]) {
        for (const path of ["/api/destinations", `/api/destinations/${mockDestination.id}`]) {
          const res = await request(app).get(path).set("Authorization", header);
          expect(res.status).toBe(401);
          expect(res.body.error.code).toBe("UNAUTHORIZED");
        }
      }
      expect(list).not.toHaveBeenCalled();
      expect(find).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/destinations", () => {
    it("requires admin", async () => {
      const anon = await request(app)
        .post("/api/destinations")
        .send({ name: "Gunung Prau" });
      expect(anon.status).toBe(401);

      const asUser = await request(app)
        .post("/api/destinations")
        .auth(userToken, { type: "bearer" })
        .send({ name: "Gunung Prau" });
      expect(asUser.status).toBe(403);
    });

    it("creates a destination with nested location/access + category links", async () => {
      vi.spyOn(destinationRepository, "slugExists").mockResolvedValueOnce(false);
      vi.spyOn(destinationRepository, "create").mockResolvedValueOnce({
        ...mockDestination,
        status: "draft",
      });
      vi.spyOn(destinationRepository, "findById").mockResolvedValue({
        ...mockDestination,
        status: "published",
      });
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([
        categoryId,
      ]);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValue([mockCategory]);
      const replace = vi
        .spyOn(destinationRepository, "replaceCategories")
        .mockResolvedValueOnce(undefined);

      const res = await request(app)
        .post("/api/destinations")
        .auth(adminToken, { type: "bearer" })
        .send({
          name: "Gunung Prau",
          difficulty: "ramah-pemula",
          location: { province: "Jawa Tengah", latitude: -7.2, longitude: 109.9 },
          access: { transport: ["Jeep"], duration: "2 jam" },
          entryFee: 20000,
          status: "published",
          categoryIds: [categoryId],
        });

      expect(res.status).toBe(201);
      // Response is built from the mocked findById row; payload correctness
      // is asserted on the create/replace calls below.
      expect(res.body.data).toMatchObject({
        categoryIds: [categoryId],
        status: "published",
        terrain: ["Gunung"],
        activities: [],
      });
      expect(replace).toHaveBeenCalledWith(mockDestination.id, [categoryId]);
      expect(destinationRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: "gunung-prau",
          difficulty: "ramah-pemula",
          province: "Jawa Tengah",
          accessTransport: ["Jeep"],
        }),
      );
    });

    it("returns 400 when a category id does not exist", async () => {
      vi.spyOn(destinationRepository, "slugExists").mockResolvedValueOnce(false);
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValueOnce([]);

      const res = await request(app)
        .post("/api/destinations")
        .auth(adminToken, { type: "bearer" })
        .send({ name: "Gunung Prau", categoryIds: [categoryId] });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("BAD_REQUEST");
    });

    it("returns 422 for invalid coordinates", async () => {
      const res = await request(app)
        .post("/api/destinations")
        .auth(adminToken, { type: "bearer" })
        .send({ name: "Gunung Prau", location: { latitude: 999 } });

      expect(res.status).toBe(422);
    });
  });

  describe("PATCH /api/destinations/:id", () => {
    it("updates fields and replaces category links when provided", async () => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValue(
        mockDestination,
      );
      vi.spyOn(categoryRepository, "findByIds").mockResolvedValue([mockCategory]);
      vi.spyOn(destinationRepository, "update").mockResolvedValueOnce({
        ...mockDestination,
        status: "published",
      });
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([
        categoryId,
      ]);
      const replace = vi
        .spyOn(destinationRepository, "replaceCategories")
        .mockResolvedValueOnce(undefined);

      const res = await request(app)
        .patch(`/api/destinations/${mockDestination.id}`)
        .auth(adminToken, { type: "bearer" })
        .send({ status: "published", categoryIds: [categoryId] });

      expect(res.status).toBe(200);
      expect(destinationRepository.update).toHaveBeenCalledWith(
        mockDestination.id,
        expect.objectContaining({ status: "published" }),
      );
      expect(replace).toHaveBeenCalledWith(mockDestination.id, [categoryId]);
      expect(res.body.data.categoryIds).toEqual([categoryId]);
      expect(res.body.data.terrain).toEqual(["Gunung"]);
      expect(res.body.data.activities).toEqual([]);
    });

    it("keeps the slug when only the name changes", async () => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValue(
        mockDestination,
      );
      const update = vi
        .spyOn(destinationRepository, "update")
        .mockResolvedValueOnce({ ...mockDestination, name: "Nama Baru" });
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValue([]);

      const res = await request(app)
        .patch(`/api/destinations/${mockDestination.id}`)
        .auth(adminToken, { type: "bearer" })
        .send({ name: "Nama Baru" });

      expect(res.status).toBe(200);
      expect(update).toHaveBeenCalledWith(
        mockDestination.id,
        expect.objectContaining({ name: "Nama Baru" }),
      );
      expect(update.mock.calls[0]?.[1]).not.toHaveProperty("slug");
    });

    it("returns 404 for an unknown id", async () => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValueOnce(undefined);

      const res = await request(app)
        .patch(`/api/destinations/${mockDestination.id}`)
        .auth(adminToken, { type: "bearer" })
        .send({ tagline: "Baru" });

      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/destinations/:id", () => {
    it("deletes a destination", async () => {
      vi.spyOn(destinationRepository, "findById").mockResolvedValueOnce(
        mockDestination,
      );
      vi.spyOn(destinationRepository, "delete").mockResolvedValueOnce(true);

      const res = await request(app)
        .delete(`/api/destinations/${mockDestination.id}`)
        .auth(adminToken, { type: "bearer" });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ id: mockDestination.id, deleted: true });
    });
  });

  describe("SIMAKSI validation & persistence", () => {
    it("rejects non-HTTPS or localhost SIMAKSI URL with 422", async () => {
      const resHttp = await request(app)
        .post("/api/destinations")
        .auth(adminToken, { type: "bearer" })
        .send({
          name: "Gunung Uji",
          simaksi: {
            required: true,
            url: "http://simaksi.example.com",
          },
        });
      expect(resHttp.status).toBe(422);

      const resLocal = await request(app)
        .post("/api/destinations")
        .auth(adminToken, { type: "bearer" })
        .send({
          name: "Gunung Uji",
          simaksi: {
            required: true,
            url: "https://localhost/simaksi",
          },
        });
      expect(resLocal.status).toBe(422);
    });

    it("creates a destination with valid SIMAKSI metadata and maps it in response", async () => {
      const simaksiRow = {
        ...mockDestination,
        simaksiRequired: true,
        simaksiUrl: "https://booking.bromotenggersemeru.org/",
        simaksiProvider: "BBTNBTS",
        simaksiFeeWeekday: 29000,
        simaksiFeeWeekend: 34000,
        simaksiQuotaInfo: "Kuota online",
        simaksiRequirements: ["KTP asli", "Surat sehat"],
        simaksiNotes: "Booking H-1",
        simaksiVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
      };
      vi.spyOn(destinationRepository, "slugExists").mockResolvedValueOnce(false);
      const createSpy = vi
        .spyOn(destinationRepository, "create")
        .mockResolvedValueOnce(simaksiRow);
      vi.spyOn(destinationRepository, "findById").mockResolvedValueOnce(simaksiRow);
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValueOnce([]);

      const res = await request(app)
        .post("/api/destinations")
        .auth(adminToken, { type: "bearer" })
        .send({
          name: "Gunung Bromo",
          simaksi: {
            required: true,
            url: "https://booking.bromotenggersemeru.org/",
            provider: "BBTNBTS",
            feeWeekday: 29000,
            feeWeekend: 34000,
            quotaInfo: "Kuota online",
            requirements: ["KTP asli", "ktp asli", "Surat sehat"],
            notes: "Booking H-1",
            verifiedAt: "2026-12-01T00:00:00.000Z",
          },
        });

      expect(res.status).toBe(201);
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          simaksiRequired: true,
          simaksiUrl: "https://booking.bromotenggersemeru.org/",
          simaksiRequirements: ["KTP asli", "Surat sehat"],
        }),
      );
      expect(res.body.data.simaksi).toEqual({
        required: true,
        url: "https://booking.bromotenggersemeru.org/",
        provider: "BBTNBTS",
        feeWeekday: 29000,
        feeWeekend: 34000,
        quotaInfo: "Kuota online",
        requirements: ["KTP asli", "Surat sehat"],
        notes: "Booking H-1",
        verifiedAt: "2026-12-01T00:00:00.000Z",
      });
    });

    it("resets simaksiVerifiedAt to null on PATCH when SIMAKSI content changes with omitted or old verifiedAt", async () => {
      const existingRow = {
        ...mockDestination,
        simaksiRequired: true,
        simaksiUrl: "https://booking.bromotenggersemeru.org/",
        simaksiProvider: "BBTNBTS",
        simaksiFeeWeekday: 29000,
        simaksiFeeWeekend: 34000,
        simaksiQuotaInfo: "Kuota online",
        simaksiRequirements: ["KTP asli"],
        simaksiNotes: null,
        simaksiVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
      };
      const updatedRow = {
        ...existingRow,
        simaksiUrl: "https://portal-baru.bromotenggersemeru.org/",
        simaksiVerifiedAt: null,
      };
      vi.spyOn(destinationRepository, "findById")
        .mockResolvedValueOnce(existingRow)
        .mockResolvedValueOnce(updatedRow);
      const updateSpy = vi
        .spyOn(destinationRepository, "update")
        .mockResolvedValueOnce(updatedRow);
      vi.spyOn(destinationRepository, "findCategoryIds").mockResolvedValueOnce([]);

      const res = await request(app)
        .patch(`/api/destinations/${mockDestination.id}`)
        .auth(adminToken, { type: "bearer" })
        .send({
          simaksi: {
            url: "https://portal-baru.bromotenggersemeru.org/",
            verifiedAt: "2026-12-01T00:00:00.000Z",
          },
        });

      expect(res.status).toBe(200);
      expect(updateSpy).toHaveBeenCalledWith(
        mockDestination.id,
        expect.objectContaining({
          simaksiUrl: "https://portal-baru.bromotenggersemeru.org/",
          simaksiVerifiedAt: null,
        }),
      );
      expect(res.body.data.simaksi.verifiedAt).toBeNull();
    });
  });
});
