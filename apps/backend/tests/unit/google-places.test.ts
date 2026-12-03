import { describe, expect, it, vi } from "vitest";
import { GooglePlacesService } from "../../src/services/GooglePlacesService";
import { AppError } from "../../src/utils/errors";
import {
  buildGoogleMapsPlaceUrl,
  sanitizePublicHttpsUrl,
} from "../../src/utils/url";

describe("GooglePlacesService & URL helpers", () => {
  it("builds runtime Google Maps redirect URL only for valid place IDs", () => {
    expect(buildGoogleMapsPlaceUrl("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(
      "https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4",
    );
    expect(buildGoogleMapsPlaceUrl("  ChIJN1t_tDeuEmsRUsoyG83frY4  ")).toBe(
      "https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4",
    );
    expect(buildGoogleMapsPlaceUrl("")).toBeNull();
    expect(buildGoogleMapsPlaceUrl("short")).toBeNull();
    expect(buildGoogleMapsPlaceUrl("bad id with spaces")).toBeNull();
    expect(buildGoogleMapsPlaceUrl(null)).toBeNull();
  });

  it("sanitizes public HTTPS URLs and rejects http/localhost/private/link-local", () => {
    expect(sanitizePublicHttpsUrl(" https://homestay.example.id/promo ")).toBe(
      "https://homestay.example.id/promo",
    );
    expect(sanitizePublicHttpsUrl("http://homestay.example.id")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://localhost:3000")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://127.0.0.1")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://10.0.0.1")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://172.16.0.1")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://192.168.1.10")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://169.254.169.254")).toBeNull();
    expect(sanitizePublicHttpsUrl("https://[::1]")).toBeNull();
    expect(sanitizePublicHttpsUrl("javascript:alert(1)")).toBeNull();
  });

  it("queries Places API (New) with exact 4-field FieldMask, locationBias, and returns placeId-only metadata", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          places: [
            {
              id: "ChIJN1t_tDeuEmsRUsoyG83frY4",
              displayName: { text: "Homestay Cemoro Indah" },
              formattedAddress: "Jl. Raya Bromo, Probolinggo",
              types: ["lodging", "point_of_interest"],
            },
            {
              id: "ChIJa1b2c3d4e5f6g7h8i9j0k1l",
              displayName: { text: "Jeep Bromo Resmi" },
              formattedAddress: "Sukapura, Probolinggo",
              types: ["travel_agency"],
            },
            {
              id: "bad",
              displayName: { text: "Invalid Place ID" },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const service = new GooglePlacesService({
      fetchFn: fetchMock,
      apiKey: "secret-places-test-key",
      timeoutMs: 5000,
    });

    const res = await service.searchText({
      textQuery: "Homestay Bromo",
      locationBias: { latitude: -7.9425, longitude: 112.953 },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("secret-places-test-key");
    expect(headers["X-Goog-FieldMask"]).toBe(
      "places.id,places.displayName,places.formattedAddress,places.types",
    );
    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.locationBias).toEqual({
      circle: {
        center: { latitude: -7.9425, longitude: 112.953 },
        radius: 25000,
      },
    });

    expect(res.items).toEqual([
      {
        placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
        name: "Homestay Cemoro Indah",
        formattedAddress: "Jl. Raya Bromo, Probolinggo",
        primaryType: "lodging",
      },
      {
        placeId: "ChIJa1b2c3d4e5f6g7h8i9j0k1l",
        name: "Jeep Bromo Resmi",
        formattedAddress: "Sukapura, Probolinggo",
        primaryType: "travel_agency",
      },
    ]);
    for (const item of res.items) {
      expect("latitude" in item).toBe(false);
      expect("longitude" in item).toBe(false);
      expect("website" in item).toBe(false);
    }
  });

  it("throws 503 PLACES_NOT_CONFIGURED when API key is missing", async () => {
    const service = new GooglePlacesService({ apiKey: "" });
    await expect(
      service.searchText({ textQuery: "Bromo" }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "PLACES_NOT_CONFIGURED",
    });
  });

  it("maps AbortError to 504 PLACES_TIMEOUT and upstream errors to 502 without leaking API key", async () => {
    const abortErr = new Error("aborted secret-key-xyz");
    abortErr.name = "AbortError";
    const timeoutService = new GooglePlacesService({
      apiKey: "secret-key-xyz",
      fetchFn: vi.fn<typeof fetch>().mockRejectedValue(abortErr),
    });
    await expect(
      timeoutService.searchText({ textQuery: "Bromo" }),
    ).rejects.toSatisfy(
      (err: AppError) =>
        err.statusCode === 504 &&
        err.code === "PLACES_TIMEOUT" &&
        !err.message.includes("secret-key-xyz"),
    );

    const upstreamService = new GooglePlacesService({
      apiKey: "secret-key-xyz",
      fetchFn: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("API key secret-key-xyz rejected", { status: 500 })),
    });
    await expect(
      upstreamService.searchText({ textQuery: "Bromo" }),
    ).rejects.toSatisfy(
      (err: AppError) =>
        err.statusCode === 502 &&
        err.code === "PLACES_UPSTREAM_ERROR" &&
        !err.message.includes("secret-key-xyz"),
    );
  });
});
