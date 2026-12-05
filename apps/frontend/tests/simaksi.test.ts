import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applySimaksiDraftToForm,
  destinationFormSchema,
  emptyDestinationForm,
  resolveFirstInvalidStepField,
  toDestinationForm,
  toDestinationPayload,
} from "../src/features/destinations/schema";
import { getSafeHttpsHost, isSafePublicHttpsUrl } from "../src/lib/url";
import { hasSimaksiInfo } from "../src/types/domain";

describe("SIMAKSI frontend helpers, schema, and URL security", () => {
  it("validates strict public HTTPS URLs and extracts hostnames", () => {
    assert.equal(
      isSafePublicHttpsUrl("https://booking.bromotenggersemeru.org/"),
      true,
    );
    assert.equal(
      getSafeHttpsHost("https://booking.bromotenggersemeru.org/jalur"),
      "booking.bromotenggersemeru.org",
    );

    for (const bad of [
      "http://booking.bromotenggersemeru.org/",
      " https://booking.bromotenggersemeru.org/",
      "https://user:pass@booking.bromotenggersemeru.org/",
      "https://localhost/simaksi",
      "https://app.localhost/simaksi",
      "https://service.local/simaksi",
      "https://db.internal/simaksi",
      "https://127.0.0.1/simaksi",
      "https://2130706433/simaksi",
      "https://0x7f.0.0.1/simaksi",
      "https://[::1]/simaksi",
      "https://intranet/simaksi",
      "https://example.com:70000/simaksi",
      "https://example.com:0443/simaksi",
      "https://münchen.de/simaksi",
      "https://g%6fogle.com/",
      "https://boo\u212Aing.example.go.id/simaksi",
      "https://\u0130stanbul.example.com/simaksi",
    ]) {
      assert.equal(isSafePublicHttpsUrl(bad), false, `expected reject: ${bad}`);
      assert.equal(getSafeHttpsHost(bad), null, `expected null host: ${bad}`);
    }

    assert.equal(
      isSafePublicHttpsUrl("https://xn--mnchen-3ya.de/simaksi"),
      true,
    );
    assert.equal(
      getSafeHttpsHost("https://XN--MNCHEN-3YA.DE/simaksi"),
      "xn--mnchen-3ya.de",
    );
  });

  it("validates destinationFormSchema SIMAKSI fields and maps payload/form", () => {
    const valid = destinationFormSchema.safeParse({
      ...emptyDestinationForm,
      name: "Gunung Bromo",
      simaksiRequired: true,
      simaksiUrl: "https://booking.bromotenggersemeru.org/",
      simaksiProvider: "BBTNBTS",
      simaksiFeeWeekday: "29000",
      simaksiFeeWeekend: "34000",
      simaksiQuotaInfo: "Kuota 2500/hari",
      simaksiRequirements: "KTP asli\nktp asli\nSurat sehat",
      simaksiNotes: "Booking H-1",
      simaksiVerified: true,
      simaksiVerifiedAt: "2026-12-01T00:00:00.000Z",
    });
    assert.equal(valid.success, true);
    if (!valid.success) return;

    const payload = toDestinationPayload(valid.data);
    assert.deepEqual(payload.simaksi, {
      required: true,
      url: "https://booking.bromotenggersemeru.org/",
      provider: "BBTNBTS",
      feeWeekday: 29000,
      feeWeekend: 34000,
      quotaInfo: "Kuota 2500/hari",
      requirements: ["KTP asli", "Surat sehat"],
      notes: "Booking H-1",
      verifiedAt: "2026-12-01T00:00:00.000Z",
    });

    const hydrated = toDestinationForm({
      name: "Gunung Bromo",
      slug: "gunung-bromo",
      tagline: null,
      description: null,
      difficulty: "menengah",
      status: "published",
      bestSeason: [],
      tags: [],
      categoryIds: [],
      location: {
        province: null,
        regency: null,
        district: null,
        latitude: null,
        longitude: null,
        accessPoint: null,
      },
      access: {
        description: null,
        transport: [],
        duration: null,
        distanceKm: null,
      },
      elevationMeters: null,
      images: [],
      guideRequired: false,
      simaksi: payload.simaksi,
    });
    assert.equal(hydrated.simaksiRequired, true);
    assert.equal(hydrated.simaksiRequirements, "KTP asli\nSurat sehat");
    assert.equal(hydrated.simaksiVerified, true);
    assert.equal(hydrated.simaksiVerifiedAt, "2026-12-01T00:00:00.000Z");

    const badUrl = destinationFormSchema.safeParse({
      ...emptyDestinationForm,
      name: "Gunung Bromo",
      simaksiUrl: "http://insecure.example.com",
    });
    assert.equal(badUrl.success, false);
  });

  it("applySimaksiDraftToForm populates fields and always resets verification", () => {
    const prev = {
      ...emptyDestinationForm,
      name: "Gunung Bromo",
      simaksiVerified: true,
      simaksiVerifiedAt: "2026-11-01T00:00:00.000Z",
    };
    const next = applySimaksiDraftToForm(prev, {
      required: true,
      url: "https://booking.bromotenggersemeru.org/",
      provider: "BBTNBTS",
      feeWeekday: 29000,
      feeWeekend: 34000,
      quotaInfo: "Kuota 2500/hari",
      requirements: ["KTP asli", "Surat sehat"],
      notes: "WNA Rp 220.000",
    });

    assert.equal(next.simaksiRequired, true);
    assert.equal(next.simaksiUrl, "https://booking.bromotenggersemeru.org/");
    assert.equal(next.simaksiProvider, "BBTNBTS");
    assert.equal(next.simaksiFeeWeekday, "29000");
    assert.equal(next.simaksiFeeWeekend, "34000");
    assert.equal(next.simaksiRequirements, "KTP asli\nSurat sehat");
    assert.equal(next.simaksiVerified, false);
    assert.equal(next.simaksiVerifiedAt, "");
  });

  it("hasSimaksiInfo returns false only when all SIMAKSI fields are empty", () => {
    assert.equal(hasSimaksiInfo(undefined), false);
    assert.equal(hasSimaksiInfo(null), false);
    assert.equal(
      hasSimaksiInfo({
        required: false,
        url: null,
        provider: null,
        feeWeekday: null,
        feeWeekend: null,
        quotaInfo: null,
        requirements: [],
        notes: null,
        verifiedAt: null,
      }),
      false,
    );
    assert.equal(
      hasSimaksiInfo({
        required: false,
        url: "https://booking.bromotenggersemeru.org/",
        provider: null,
        feeWeekday: null,
        feeWeekend: null,
        quotaInfo: null,
        requirements: [],
        notes: null,
        verifiedAt: null,
      }),
      true,
    );
  });

  it("resolveFirstInvalidStepField aligns targetStep, notice, and focus to earliest invalid step", () => {
    const steps = [
      { key: "info" },
      { key: "klasifikasi" },
      { key: "lokasi" },
      { key: "simaksi" },
      { key: "media" },
    ] as const;
    const stepFields = {
      info: ["name", "slug"],
      klasifikasi: ["elevationMeters", "bestSeason"],
      lokasi: ["latitude", "longitude"],
      simaksi: ["simaksiUrl"],
      media: ["images", "status"],
    } as const;

    // Object insertion puts latitude first, but step order must pick klasifikasi (index 1) & elevationMeters
    const resolved = resolveFirstInvalidStepField(
      {
        latitude: "Latitude harus angka -90–90",
        elevationMeters: "Ketinggian harus angka -500–9000",
      },
      steps,
      stepFields,
    );

    assert.deepEqual(resolved, {
      targetStep: 1,
      firstKey: "elevationMeters",
      firstMessage: "Ketinggian harus angka -500–9000",
    });
  });
});
