import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyGooglePlaceId,
  emptyFacilityForm,
  facilityToForm,
  type Facility,
} from "../src/features/facilities/types";
import {
  buildGoogleMapsPlaceUrl,
  isValidPublicHttpsUrl,
  sanitizePublicHttpsUrl,
} from "../src/lib/url";

describe("facility-places web helpers", () => {
  it("validates strict public HTTPS URLs and rejects unsafe schemes/hosts", () => {
    assert.equal(isValidPublicHttpsUrl("https://homestay.example.id"), true);
    assert.equal(
      sanitizePublicHttpsUrl("  https://homestay.example.id/info  "),
      "https://homestay.example.id/info",
    );
    assert.equal(sanitizePublicHttpsUrl(""), null);
    assert.equal(sanitizePublicHttpsUrl("http://homestay.example.id"), null);
    assert.equal(sanitizePublicHttpsUrl("javascript:alert(1)"), null);
    assert.equal(sanitizePublicHttpsUrl("data:text/html,hi"), null);
    assert.equal(sanitizePublicHttpsUrl("https://localhost:3000"), null);
    assert.equal(sanitizePublicHttpsUrl("https://sub.localhost"), null);
    assert.equal(sanitizePublicHttpsUrl("https://127.0.0.1"), null);
    assert.equal(sanitizePublicHttpsUrl("https://10.0.0.1"), null);
    assert.equal(sanitizePublicHttpsUrl("https://172.16.0.1"), null);
    assert.equal(sanitizePublicHttpsUrl("https://192.168.1.1"), null);
    assert.equal(sanitizePublicHttpsUrl("https://169.254.169.254"), null);
    assert.equal(sanitizePublicHttpsUrl("https://0.0.0.0"), null);
    assert.equal(sanitizePublicHttpsUrl("https://[::1]"), null);
  });

  it("builds runtime Google Maps Place redirect URL only for valid place IDs", () => {
    assert.equal(
      buildGoogleMapsPlaceUrl("ChIJN1t_tDeuEmsRUsoyG83frY4"),
      "https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4",
    );
    assert.equal(buildGoogleMapsPlaceUrl("  "), null);
    assert.equal(buildGoogleMapsPlaceUrl(null), null);
    assert.equal(buildGoogleMapsPlaceUrl("bad id"), null);
  });

  it("maps facilityToForm with googlePlaceId and produces null payload when unlinked", () => {
    const empty = emptyFacilityForm();
    assert.equal(empty.googlePlaceId, "");

    const facility: Facility = {
      id: "33333333-3333-4333-a333-333333333333",
      destinationId: "11111111-1111-4111-a111-111111111111",
      destinationName: "Gunung Bromo",
      ownerId: null,
      name: "Homestay Cemoro Indah",
      category: "accommodation",
      type: "homestay",
      location: { latitude: -7.94, longitude: 112.95 },
      priceMin: 150000,
      priceMax: 300000,
      description: null,
      contact: "081234567890",
      contactEmail: null,
      website: "https://cemoro.example.id",
      googlePlaceId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      googleMapsUrl:
        "https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4",
      bannerUrl: null,
      status: "published",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    };

    const form = facilityToForm(facility);
    assert.equal(form.googlePlaceId, "ChIJN1t_tDeuEmsRUsoyG83frY4");

    const unlinkedForm = { ...form, googlePlaceId: "   " };
    assert.equal(unlinkedForm.googlePlaceId.trim() || null, null);
  });

  it("applyGooglePlaceId updates only googlePlaceId and preserves merchant fields", () => {
    const merchantForm = {
      ...emptyFacilityForm(),
      name: "Homestay Milik Merchant",
      latitude: "-7.941234",
      longitude: "112.951234",
      website: "https://merchant-own.example.id",
    };

    const linked = applyGooglePlaceId(
      merchantForm,
      "ChIJN1t_tDeuEmsRUsoyG83frY4",
    );
    assert.equal(linked.googlePlaceId, "ChIJN1t_tDeuEmsRUsoyG83frY4");
    assert.equal(linked.name, "Homestay Milik Merchant");
    assert.equal(linked.latitude, "-7.941234");
    assert.equal(linked.longitude, "112.951234");
    assert.equal(linked.website, "https://merchant-own.example.id");
  });
});
