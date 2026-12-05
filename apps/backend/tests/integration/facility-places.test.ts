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
import { destinationRepository } from "../../src/repositories/DestinationRepository";
import { facilityRepository } from "../../src/repositories/FacilityRepository";
import { googlePlacesService } from "../../src/services/GooglePlacesService";
import { signAccessToken } from "../../src/utils/jwt";

const DEST_ID = "11111111-1111-4111-a111-111111111111";
const DRAFT_DEST_ID = "22222222-2222-4222-a222-222222222222";
const FACILITY_ID = "33333333-3333-4333-a333-333333333333";
const MERCHANT_ID = "44444444-4444-4444-a444-444444444444";

describe("Facility Google Places & Redirect API (/api/facilities)", () => {
  const app = createApp();
  let adminToken: string;
  let merchantToken: string;
  let rateLimitMerchantToken: string;
  let wisatawanToken: string;

  beforeAll(async () => {
    adminToken = await signAccessToken({
      sub: "aaaaaaaa-1111-4111-a111-111111111111",
      email: "admin-places@dolenae.id",
      role: "admin",
    });
    merchantToken = await signAccessToken({
      sub: MERCHANT_ID,
      email: "merchant-places@dolenae.id",
      role: "merchant",
    });
    rateLimitMerchantToken = await signAccessToken({
      sub: "55555555-5555-4555-a555-555555555555",
      email: "merchant-ratelimit@dolenae.id",
      role: "merchant",
    });
    wisatawanToken = await signAccessToken({
      sub: "66666666-6666-4666-a666-666666666666",
      email: "wisatawan-places@dolenae.id",
      role: "wisatawan",
    });
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces RBAC on POST /api/facilities/places/search (401/403/200) before /facilities/:id", async () => {
    const unauth = await request(app)
      .post("/api/facilities/places/search")
      .send({ query: "Homestay Bromo" });
    expect(unauth.status).toBe(401);

    const asUser = await request(app)
      .post("/api/facilities/places/search")
      .auth(wisatawanToken, { type: "bearer" })
      .send({ query: "Homestay Bromo" });
    expect(asUser.status).toBe(403);

    const searchSpy = vi
      .spyOn(googlePlacesService, "searchText")
      .mockResolvedValue({
        items: [
          {
            placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
            name: "Homestay Cemoro",
            formattedAddress: "Probolinggo",
            primaryType: "lodging",
          },
        ],
      });

    const asMerchant = await request(app)
      .post("/api/facilities/places/search")
      .auth(merchantToken, { type: "bearer" })
      .send({ query: "Homestay Bromo" });
    expect(asMerchant.status).toBe(200);
    expect(asMerchant.body.data.items).toHaveLength(1);

    const asAdmin = await request(app)
      .post("/api/facilities/places/search")
      .auth(adminToken, { type: "bearer" })
      .send({ query: "Homestay Bromo" });
    expect(asAdmin.status).toBe(200);
    expect(searchSpy).toHaveBeenCalledTimes(2);
  });

  it("blocks merchant from probing draft destinationId (404) while allowing admin", async () => {
    vi.spyOn(destinationRepository, "findById").mockResolvedValue({
      id: DRAFT_DEST_ID,
      name: "Destinasi Rahasia",
      status: "draft",
      latitude: "-7.9425",
      longitude: "112.953",
    } as never);
    const searchSpy = vi
      .spyOn(googlePlacesService, "searchText")
      .mockResolvedValue({ items: [] });

    const merchantRes = await request(app)
      .post("/api/facilities/places/search")
      .auth(merchantToken, { type: "bearer" })
      .send({ query: "Warung", destinationId: DRAFT_DEST_ID });
    expect(merchantRes.status).toBe(404);
    expect(searchSpy).not.toHaveBeenCalled();

    const adminRes = await request(app)
      .post("/api/facilities/places/search")
      .auth(adminToken, { type: "bearer" })
      .send({ query: "Warung", destinationId: DRAFT_DEST_ID });
    expect(adminRes.status).toBe(200);
    expect(searchSpy).toHaveBeenCalledWith({
      textQuery: "Warung",
      locationBias: { latitude: -7.9425, longitude: 112.953 },
    });
  });

  it("persists googlePlaceId, derives googleMapsUrl at runtime, unlinks cleanly, and enforces strict HTTPS website", async () => {
    vi.spyOn(destinationRepository, "findById").mockResolvedValue({
      id: DEST_ID,
      name: "Gunung Bromo",
      status: "published",
      latitude: "-7.9425",
      longitude: "112.953",
    } as never);

    const badWebsite = await request(app)
      .post("/api/facilities")
      .auth(merchantToken, { type: "bearer" })
      .send({
        destinationId: DEST_ID,
        name: "Homestay Uji",
        category: "accommodation",
        type: "homestay",
        latitude: -7.94,
        longitude: 112.95,
        contact: "081234567890",
        website: "http://insecure.example.id",
      });
    expect(badWebsite.status).toBe(422);

    const localWebsite = await request(app)
      .post("/api/facilities")
      .auth(merchantToken, { type: "bearer" })
      .send({
        destinationId: DEST_ID,
        name: "Homestay Uji",
        category: "accommodation",
        type: "homestay",
        latitude: -7.94,
        longitude: 112.95,
        contact: "081234567890",
        website: "https://localhost:3000",
      });
    expect(localWebsite.status).toBe(422);

    const now = new Date();
    const createSpy = vi
      .spyOn(facilityRepository, "create")
      .mockImplementation(async (data) => ({
        id: FACILITY_ID,
        destinationId: data.destinationId,
        destinationName: "Gunung Bromo",
        ownerId: data.ownerId ?? MERCHANT_ID,
        name: data.name,
        category: data.category,
        type: data.type ?? "lainnya",
        latitude: data.latitude,
        longitude: data.longitude,
        priceMin: data.priceMin ?? null,
        priceMax: data.priceMax ?? null,
        description: data.description ?? null,
        contact: data.contact,
        contactEmail: data.contactEmail ?? null,
        website: data.website ?? null,
        googlePlaceId: data.googlePlaceId ?? null,
        bannerUrl: data.bannerUrl ?? null,
        status: data.status ?? "pending",
        createdAt: now,
        updatedAt: now,
      }));

    const createdRes = await request(app)
      .post("/api/facilities")
      .auth(merchantToken, { type: "bearer" })
      .send({
        destinationId: DEST_ID,
        name: "Homestay Uji",
        category: "accommodation",
        type: "homestay",
        latitude: -7.94,
        longitude: 112.95,
        contact: "081234567890",
        website: "",
        googlePlaceId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      });
    expect(createdRes.status).toBe(201);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        website: null,
        googlePlaceId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      }),
    );
    expect(createdRes.body.data.googlePlaceId).toBe("ChIJN1t_tDeuEmsRUsoyG83frY4");
    expect(createdRes.body.data.googleMapsUrl).toBe(
      "https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4",
    );

    vi.spyOn(facilityRepository, "findById").mockResolvedValue({
      id: FACILITY_ID,
      destinationId: DEST_ID,
      destinationName: "Gunung Bromo",
      ownerId: MERCHANT_ID,
      name: "Homestay Uji",
      category: "accommodation",
      type: "homestay",
      latitude: "-7.94",
      longitude: "112.95",
      priceMin: null,
      priceMax: null,
      description: null,
      contact: "081234567890",
      contactEmail: null,
      website: null,
      googlePlaceId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      bannerUrl: null,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });
    const updateSpy = vi
      .spyOn(facilityRepository, "update")
      .mockResolvedValue({
        id: FACILITY_ID,
        destinationId: DEST_ID,
        destinationName: "Gunung Bromo",
        ownerId: MERCHANT_ID,
        name: "Homestay Uji",
        category: "accommodation",
        type: "homestay",
        latitude: "-7.94",
        longitude: "112.95",
        priceMin: null,
        priceMax: null,
        description: null,
        contact: "081234567890",
        contactEmail: null,
        website: null,
        googlePlaceId: null,
        bannerUrl: null,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });

    const unlinkRes = await request(app)
      .patch(`/api/facilities/${FACILITY_ID}`)
      .auth(merchantToken, { type: "bearer" })
      .send({ googlePlaceId: null });
    expect(unlinkRes.status).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(FACILITY_ID, {
      googlePlaceId: null,
      status: "pending",
    });
    expect(unlinkRes.body.data.googlePlaceId).toBeNull();
    expect(unlinkRes.body.data.googleMapsUrl).toBeNull();
  });

  it("rate limits POST /api/facilities/places/search after 20 requests per minute", async () => {
    vi.spyOn(googlePlacesService, "searchText").mockResolvedValue({
      items: [],
    });

    for (let i = 0; i < 20; i += 1) {
      const res = await request(app)
        .post("/api/facilities/places/search")
        .auth(rateLimitMerchantToken, { type: "bearer" })
        .send({ query: `Warung ${i}` });
      expect(res.status).toBe(200);
    }

    const blocked = await request(app)
      .post("/api/facilities/places/search")
      .auth(rateLimitMerchantToken, { type: "bearer" })
      .send({ query: "Warung 21" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("PLACES_SEARCH_RATE_LIMITED");
  });

  it("returns uniform 404 to merchants creating or relinking onto a draft destination (even without coords) while allowing admin", async () => {
    const now = new Date();
    vi.spyOn(destinationRepository, "findById").mockResolvedValue({
      id: DRAFT_DEST_ID,
      name: "Destinasi Draft",
      status: "draft",
      latitude: null,
      longitude: null,
    } as never);

    const merchantCreate = await request(app)
      .post("/api/facilities")
      .auth(merchantToken, { type: "bearer" })
      .send({
        destinationId: DRAFT_DEST_ID,
        name: "Homestay Draft",
        category: "accommodation",
        type: "homestay",
        latitude: -7.94,
        longitude: 112.95,
        contact: "081234567890",
      });
    expect(merchantCreate.status).toBe(404);

    vi.spyOn(facilityRepository, "findById").mockResolvedValue({
      id: FACILITY_ID,
      destinationId: DEST_ID,
      destinationName: "Gunung Bromo",
      ownerId: MERCHANT_ID,
      name: "Homestay Uji",
      category: "accommodation",
      type: "homestay",
      latitude: "-7.94",
      longitude: "112.95",
      priceMin: null,
      priceMax: null,
      description: null,
      contact: "081234567890",
      contactEmail: null,
      website: null,
      googlePlaceId: null,
      bannerUrl: null,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    const merchantRelink = await request(app)
      .patch(`/api/facilities/${FACILITY_ID}`)
      .auth(merchantToken, { type: "bearer" })
      .send({ destinationId: DRAFT_DEST_ID });
    expect(merchantRelink.status).toBe(404);

    vi.spyOn(destinationRepository, "findById").mockResolvedValue({
      id: DRAFT_DEST_ID,
      name: "Destinasi Draft",
      status: "draft",
      latitude: "-7.9425",
      longitude: "112.953",
    } as never);
    vi.spyOn(facilityRepository, "create").mockResolvedValue({
      id: FACILITY_ID,
      destinationId: DRAFT_DEST_ID,
      destinationName: "Destinasi Draft",
      ownerId: "aaaaaaaa-1111-4111-a111-111111111111",
      name: "Homestay Admin Draft",
      category: "accommodation",
      type: "homestay",
      latitude: "-7.94",
      longitude: "112.95",
      priceMin: null,
      priceMax: null,
      description: null,
      contact: "081234567890",
      contactEmail: null,
      website: null,
      googlePlaceId: null,
      bannerUrl: null,
      status: "published",
      createdAt: now,
      updatedAt: now,
    });
    vi.spyOn(facilityRepository, "update").mockResolvedValue({
      id: FACILITY_ID,
      destinationId: DRAFT_DEST_ID,
      destinationName: "Destinasi Draft",
      ownerId: MERCHANT_ID,
      name: "Homestay Uji",
      category: "accommodation",
      type: "homestay",
      latitude: "-7.94",
      longitude: "112.95",
      priceMin: null,
      priceMax: null,
      description: null,
      contact: "081234567890",
      contactEmail: null,
      website: null,
      googlePlaceId: null,
      bannerUrl: null,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    const adminCreate = await request(app)
      .post("/api/facilities")
      .auth(adminToken, { type: "bearer" })
      .send({
        destinationId: DRAFT_DEST_ID,
        name: "Homestay Admin Draft",
        category: "accommodation",
        type: "homestay",
        latitude: -7.94,
        longitude: 112.95,
        contact: "081234567890",
      });
    expect(adminCreate.status).toBe(201);

    const adminRelink = await request(app)
      .patch(`/api/facilities/${FACILITY_ID}`)
      .auth(adminToken, { type: "bearer" })
      .send({ destinationId: DRAFT_DEST_ID });
    expect(adminRelink.status).toBe(200);
  });
});
