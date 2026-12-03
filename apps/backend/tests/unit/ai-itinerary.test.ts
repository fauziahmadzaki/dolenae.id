import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AppConfig } from "../../src/config/AppConfig";
import { settingsService } from "../../src/services/SettingsService";
import { bmkgService } from "../../src/services/BmkgService";
import { aiService } from "../../src/services/ai/AiService";
import { geminiService } from "../../src/services/ai/GeminiService";
import { itineraryService, resolveCatalogSimaksiFee } from "../../src/services/ai/ItineraryService";
import { aiPayloadValidator } from "../../src/services/ai/AiPayloadValidator";
import { createPlanSchema } from "../../src/schemas/plan.schema";
import {
  buildSimaksiGroundedLines,
  capGroundedLines,
} from "../../src/services/ai/SimaksiChecklistHelper";
import type { AiContext } from "../../src/types/ai";

const destinationId = "11111111-1111-4111-a111-111111111111";
const routeId = "22222222-2222-4222-a222-222222222222";
const supportId = "33333333-3333-4333-a333-333333333333";

const context: AiContext = {
  preference: {},
  destinations: [
    {
      id: destinationId,
      name: "Gunung Uji",
      slug: "gunung-uji",
      tagline: "Puncak uji",
      images: ["https://example.test/gunung.jpg"],
      province: "Jawa Timur",
      regency: "Kabupaten Uji",
      difficulty: "menengah",
      elevationMeters: 2300,
      bestSeason: ["Juni - Juli"],
      guideRequired: false,
      description: "Destinasi uji.",
      categories: ["Gunung", "Hiking"],
    },
  ],
  supports: [
    {
      id: supportId,
      destinationId,
      name: "Homestay Uji",
      category: "accommodation",
      priceMin: 200000,
      priceMax: 250000,
      priceLabel: "Rp 200.000",
      locationLabel: "Dekat basecamp",
      verified: true,
    },
  ],
  routes: [
    {
      id: routeId,
      destinationId,
      name: "Jalur Uji",
      surface: "setapak",
      status: "terverifikasi",
      totalDistanceKm: 2.5,
      totalGainMeters: 300,
      estimatedDurationMinutes: 90,
    },
  ],
  relaxed: [],
  queryMatched: true,
  unmatchedTerms: [],
  invalidDestinationIds: [],
};

describe("AI itinerary", () => {
  it("builds a grounded deterministic itinerary", () => {
    const result = itineraryService.build(context, {
      durationDays: 1,
      needsAccommodation: true,
    });

    expect(result.engine).toBe("deterministic");
    expect(result.itinerary.days).toHaveLength(1);
    expect(result.itinerary.days[0]?.items[0]?.destinationId).toBe(
      destinationId,
    );
    expect(result.itinerary.days[0]?.items[0]?.routeId).toBe(routeId);
    expect(result.briefing.grounded.join(" ")).toContain("2.5 km");
    expect(result.briefing.general.length).toBeGreaterThan(0);
    expect(result.sources.map((source) => source.type)).toContain("route");
    expect(result.sources.map((source) => source.type)).toContain("support");
  });

  it("schedules every explicitly selected destination across the days", () => {
    const secondId = "44444444-4444-4444-a444-444444444444";
    const thirdId = "55555555-5555-4555-a555-555555555555";
    const first = context.destinations[0]!;
    const selectedContext: AiContext = {
      ...context,
      preference: { destinationIds: [destinationId, secondId, thirdId] },
      destinations: [
        first,
        { ...first, id: secondId, name: "Gunung Dua", slug: "gunung-dua" },
        { ...first, id: thirdId, name: "Gunung Tiga", slug: "gunung-tiga" },
      ],
    };

    const result = itineraryService.build(selectedContext, {
      destinationIds: [destinationId, secondId, thirdId],
      durationDays: 2,
    });

    expect(result.itinerary.days).toHaveLength(2);
    expect(
      result.itinerary.days.flatMap((day) =>
        day.items.map((item) => item.destinationName),
      ),
    ).toEqual(["Gunung Uji", "Gunung Dua", "Gunung Tiga"]);
    expect(result.itinerary.days[0]?.items).toHaveLength(2);
  });

  it("builds a complete cost-aware checklist without filling the budget", () => {
    const result = itineraryService.build(context, {
      durationDays: 1,
      budgetPerPerson: 1500000,
      needsAccommodation: true,
      needsTransport: true,
    });

    expect(result.checklistItems.length).toBeGreaterThanOrEqual(12);
    expect(result.checklist).toEqual(
      result.checklistItems.map((item) => item.name),
    );
    expect(
      result.checklistItems.some((item) => item.name.startsWith("Tiket masuk")),
    ).toBe(false);
    expect(
      result.checklistItems.some((item) => item.category === "biaya"),
    ).toBe(true);
    expect(
      result.checklistItems.find((item) => item.name.includes("Jaket"))
        ?.estimatedCost,
    ).toBeNull();
    const total = result.checklistItems.reduce(
      (sum, item) => sum + (item.estimatedCost ?? 0),
      0,
    );
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(1500000);
  });

  it("adds flight and ferry alternatives when the origin province differs", () => {
    const result = itineraryService.build(context, {
      durationDays: 1,
      budgetPerPerson: 1500000,
      originProvince: "Jawa Barat",
    });
    const alternatives = result.checklistItems.filter(
      (item) => item.alternativeGroup === "transport-antarprovinsi",
    );

    expect(alternatives).toHaveLength(2);
    expect(
      alternatives.find((item) => item.name.includes("pesawat"))?.selected,
    ).toBe(true);
    expect(
      alternatives.find((item) => item.name.includes("kapal"))?.selected,
    ).toBe(false);
  });

  it("does not add interprovince alternatives when the province matches", () => {
    const result = itineraryService.build(context, {
      durationDays: 1,
      budgetPerPerson: 1500000,
      originProvince: "Jawa Timur",
    });

    expect(
      result.checklistItems.some(
        (item) => item.alternativeGroup === "transport-antarprovinsi",
      ),
    ).toBe(false);
  });

  it("warns when no destination matches", () => {
    const result = itineraryService.build(
      { ...context, destinations: [], supports: [], routes: [] },
      { durationDays: 2 },
    );

    expect(result.itinerary.days).toHaveLength(0);
    expect(result.briefing.warnings[0]).toContain("Tidak ada destinasi");
  });

  it("warns when filters were relaxed", () => {
    const result = itineraryService.build(
      { ...context, relaxed: ["aktivitas", "medan"] },
      { durationDays: 1 },
    );

    expect(result.briefing.warnings.join(" ")).toContain(
      "Filter aktivitas dilonggarkan",
    );
    expect(result.briefing.warnings.join(" ")).toContain(
      "Filter medan dilonggarkan",
    );
  });

  it("adds a not-found notice and warning", () => {
    const result = itineraryService.build(context, { durationDays: 1 });
    const withNotice = aiService.attachQueryNotice(result, {
      ...context,
      queryMatched: false,
      unmatchedTerms: ["everest"],
    });

    expect(withNotice.notice).toContain("belum ada di Dolenae");
    expect(withNotice.briefing.warnings.join(" ")).toContain("everest");
  });

  it("builds card-ready recommendations from the grounded context", () => {
    const payload = itineraryService.build(context, { durationDays: 1 });
    const cards = itineraryService.buildRecommendations(
      { ...context, preference: { needsAccommodation: true } },
      payload,
    );

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      destinationId,
      name: "Gunung Uji",
      slug: "gunung-uji",
      rank: 1,
      score: 95,
      difficulty: "menengah",
    });
    expect(cards[0]?.reasons.join(" ")).toContain("Jalur Uji");
    expect(cards[0]?.reasons.join(" ")).toContain("Homestay Uji");
  });

  it("marks recommendation reasons as alternatives when the query misses", () => {
    const payload = itineraryService.build(context, { durationDays: 1 });
    const cards = itineraryService.buildRecommendations(
      { ...context, queryMatched: false, unmatchedTerms: ["everest"] },
      payload,
    );

    expect(cards[0]?.reasons.join(" ")).toContain("everest");
  });

  it("drops unknown IDs from an LLM payload", () => {
    const result = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Trip Uji",
          summary: "Ringkasan",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: "Gunung Uji",
                  routeId,
                  activity: "Eksplor",
                },
                {
                  destinationId: "99999999-9999-4999-a999-999999999999",
                  destinationName: "Tempat Halusinasi",
                  routeId: "88888888-8888-4888-a888-888888888888",
                  activity: "Eksplor",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: ["Info umum"], warnings: [] },
        checklist: ["Jaket"],
      },
      context,
      "gemini",
      "gemini-uji",
    );

    expect(result).not.toBeNull();
    const [known, unknown] = result!.itinerary.days[0]!.items;
    expect(known?.destinationId).toBe(destinationId);
    expect(known?.routeId).toBe(routeId);
    expect(unknown?.destinationId).toBeNull();
    expect(unknown?.routeId).toBeNull();
    expect(result!.sources).toHaveLength(2);
    expect(result!.engine).toBe("gemini");
  });

  it("rejects a payload that drops an explicitly selected destination", () => {
    const secondId = "44444444-4444-4444-a444-444444444444";
    const selectedContext: AiContext = {
      ...context,
      preference: { destinationIds: [destinationId, secondId] },
      destinations: [
        ...context.destinations,
        {
          ...context.destinations[0]!,
          id: secondId,
          name: "Gunung Dua",
          slug: "gunung-dua",
        },
      ],
    };

    const result = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Trip Uji",
          summary: "Ringkasan",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: "Gunung Uji",
                  activity: "Eksplor",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: [],
      },
      selectedContext,
      "gemini",
    );

    expect(result).toBeNull();
  });

  it("keeps detailed AI checklist items with costs", () => {
    const result = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Trip Uji",
          summary: "Ringkasan",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: "Gunung Uji",
                  activity: "Eksplor",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: [],
        checklistItems: [
          {
            name: "Tiket masuk Gunung Uji",
            category: "biaya",
            estimatedCost: "Rp 30.000",
            note: "Per orang",
            isRequired: true,
          },
          {
            name: "Air minum 2L",
            category: "perlengkapan",
            estimatedCost: 20000,
            isRequired: false,
          },
        ],
      },
      context,
      "gemini",
    );

    expect(result).not.toBeNull();
    expect(result!.checklist).toEqual([
      "Tiket masuk Gunung Uji",
      "Air minum 2L",
    ]);
    expect(result!.checklistItems[0]).toMatchObject({
      name: "Tiket masuk Gunung Uji",
      category: "biaya",
      estimatedCost: 30000,
      note: "Per orang",
      isRequired: true,
    });
    expect(result!.checklistItems[1]?.isRequired).toBe(false);
  });

  it("rejects an ungrounded payload when destinations exist", () => {
    const result = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Trip Uji",
          summary: "Ringkasan",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationName: "Tempat Halusinasi",
                  activity: "Eksplor",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: [],
      },
      context,
      "gemini",
    );

    expect(result).toBeNull();
  });

  it("rejects a payload without valid days", () => {
    const result = aiPayloadValidator.validate(
      { itinerary: { title: "x", summary: "y", days: [] } },
      context,
      "gemini",
    );
    expect(result).toBeNull();
  });

  it("highlights lowest facility costs without forcing beginner difficulty on low-cost queries", () => {
    const beginnerId = "66666666-6666-4666-a666-666666666666";
    const lowCostContext: AiContext = {
      preference: {
        rawText: "coba buatkan trip yang murah",
        preferLowCost: true,
      },
      destinations: [
        {
          id: beginnerId,
          name: "Bukit Murah",
          slug: "bukit-murah",
          tagline: "Panorama terjangkau",
          images: ["https://example.test/bukit.jpg"],
          province: "Jawa Tengah",
          regency: "Wonosobo",
          difficulty: "ramah-pemula",
          elevationMeters: 1850,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "Bukit hemat biaya.",
          categories: ["Bukit", "Hiking"],
          estimatedCostPerPerson: 190_000,
          costSummary: "Estimasi mulai Rp 190.000/orang",
        },
      ],
      supports: [
        {
          id: "sup-mahal",
          destinationId: beginnerId,
          name: "Jeep Mahal",
          category: "transport",
          priceMin: 650_000,
          priceMax: 650_000,
          priceLabel: "Rp 650.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-ojek",
          destinationId: beginnerId,
          name: "Ojek Murah",
          category: "transport",
          priceMin: 25_000,
          priceMax: 30_000,
          priceLabel: "Rp 25.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-warung",
          destinationId: beginnerId,
          name: "Warung Hemat",
          category: "food",
          priceMin: 15_000,
          priceMax: 25_000,
          priceLabel: "Rp 15.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-inap",
          destinationId: beginnerId,
          name: "Basecamp Hemat",
          category: "accommodation",
          priceMin: 150_000,
          priceMax: 200_000,
          priceLabel: "Rp 150.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const payload = itineraryService.build(
      lowCostContext,
      lowCostContext.preference,
    );
    const cards = itineraryService.buildRecommendations(lowCostContext, payload);
    const attached = aiService.attachQueryNotice(payload, lowCostContext);

    expect(payload.itinerary.title).toContain("hemat");
    expect(payload.itinerary.summary).toContain("terjangkau");
    expect(attached.notice).toBeUndefined();
    expect(cards).toHaveLength(1);
    expect(cards[0]?.reasons[0]).toContain("Warung Hemat");
    expect(cards[0]?.reasons[0]).toContain("Ojek Murah");
    expect(cards[0]?.reasons[0]).toContain("Basecamp Hemat");
    expect(cards[0]?.reasons[0]).toContain("Rp 190.000");
    expect(cards[0]?.reasons[0]).not.toContain("Jeep Mahal");
    expect(cards[0]?.reasons.join(" ")).not.toContain("kesulitan Ramah pemula");
  });

  it("falls back across active gemini 3.5+ models on 404 without legacy 1.x/2.x calls", async () => {
    const configSpy = vi.spyOn(AppConfig, "load").mockReturnValue({
      aiTimeoutMs: 5000,
    } as never);
    const settingsSpy = vi
      .spyOn(settingsService, "getGeminiConfig")
      .mockResolvedValue({
        apiKey: "AIzaTestKey",
        model: "gemini-3.5-flash-lite",
        source: "db",
      });
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "models/gemini-3.5-flash-lite not found" },
          }),
          { status: 404, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Koneksi berhasil." }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchSpy);

    try {
      const res = await geminiService.testConnection("Halo");
      expect(res.model).toBe("gemini-3.5-flash");
      expect(res.text).toBe("Koneksi berhasil.");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const calledUrls = fetchSpy.mock.calls.map((call) => String(call[0]));
      expect(calledUrls[0]).toContain("gemini-3.5-flash-lite");
      expect(calledUrls[1]).toContain("gemini-3.5-flash");
      for (const url of calledUrls) {
        expect(url).not.toMatch(/gemini-(?:1\.|2\.|3\.0)/i);
      }
    } finally {
      configSpy.mockRestore();
      settingsSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("skips deprecated gemini-2.5-flash and retired gemini-3-pro-preview configs to use gemini-3.5-flash-lite first", async () => {
    const configSpy = vi.spyOn(AppConfig, "load").mockReturnValue({
      aiTimeoutMs: 5000,
    } as never);
    const settingsSpy = vi
      .spyOn(settingsService, "getGeminiConfig")
      .mockResolvedValueOnce({
        apiKey: "AIzaTestKey",
        model: "gemini-2.5-flash",
        source: "db",
      })
      .mockResolvedValueOnce({
        apiKey: "AIzaTestKey",
        model: "gemini-3-pro-preview",
        source: "db",
      });
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Aktif 3.5+." }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Aktif 3.5+." }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchSpy);

    try {
      const first = await geminiService.testConnection("Halo");
      const second = await geminiService.testConnection("Halo");
      expect(first.model).toBe("gemini-3.5-flash-lite");
      expect(second.model).toBe("gemini-3.5-flash-lite");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      for (const call of fetchSpy.mock.calls) {
        const url = String(call[0]);
        expect(url).toContain("gemini-3.5-flash-lite");
        expect(url).not.toMatch(/gemini-(?:1\.|2\.|3(?:\.[0-4]|-))/i);
      }
    } finally {
      configSpy.mockRestore();
      settingsSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("never leaks raw provider or network error messages on admin Gemini calls", async () => {
    const configSpy = vi.spyOn(AppConfig, "load").mockReturnValue({
      aiTimeoutMs: 5000,
    } as never);
    const settingsSpy = vi
      .spyOn(settingsService, "getGeminiConfig")
      .mockResolvedValue({
        apiKey: "AIzaTestKey",
        model: "gemini-3.5-flash-lite",
        source: "db",
      });
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "SECRET_PROVIDER_REASON_DO_NOT_LEAK" },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
      )
      .mockRejectedValueOnce(new Error("SECRET_NETWORK_STACK_DO_NOT_LEAK"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "SECRET_MODELS_ERROR_DO_NOT_LEAK" },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      )
      .mockRejectedValueOnce(new Error("SECRET_LIST_EXCEPTION_DO_NOT_LEAK"));
    vi.stubGlobal("fetch", fetchSpy);

    try {
      await expect(geminiService.testConnection("Halo")).rejects.toMatchObject({
        code: "AI_TEST_FAILED",
        details: { reason: "HTTP 403" },
      });
      await expect(geminiService.testConnection("Halo")).rejects.toMatchObject({
        code: "AI_TEST_FAILED",
        details: { reason: "Permintaan ke layanan Gemini gagal" },
      });
      await expect(geminiService.listModels()).rejects.toMatchObject({
        code: "AI_MODELS_FAILED",
        details: { reason: "HTTP 401" },
      });
      await expect(geminiService.listModels()).rejects.toMatchObject({
        code: "AI_MODELS_FAILED",
        details: { reason: "Permintaan ke layanan Gemini gagal" },
      });
    } finally {
      configSpy.mockRestore();
      settingsSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("orders budget recommendation cards deterministically by lowest cost even if Gemini day 1 picks a pricier stop", () => {
    const mahalId = "77777777-7777-4777-a777-777777777771";
    const murahId = "77777777-7777-4777-a777-777777777772";
    const budgetContext: AiContext = {
      preference: { rawText: "trip murah", preferLowCost: true },
      destinations: [
        {
          id: murahId,
          name: "Gunung Murah",
          slug: "gunung-murah",
          tagline: "Hemat",
          images: [],
          province: "Jawa Tengah",
          regency: "Wonosobo",
          difficulty: "menengah",
          elevationMeters: 2000,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "Hemat.",
          categories: ["Gunung"],
          estimatedCostPerPerson: 130_000,
        },
        {
          id: mahalId,
          name: "Bukit Agak Mahal",
          slug: "bukit-mahal",
          tagline: "Biasa",
          images: [],
          province: "Jawa Timur",
          regency: "Malang",
          difficulty: "ramah-pemula",
          elevationMeters: 1200,
          bestSeason: ["Juli"],
          guideRequired: false,
          description: "Agak mahal.",
          categories: ["Bukit"],
          estimatedCostPerPerson: 200_000,
        },
      ],
      supports: [
        {
          id: "sup-mahal-stay",
          destinationId: mahalId,
          name: "Homestay Agak Mahal",
          category: "accommodation",
          priceMin: 200_000,
          priceMax: 250_000,
          priceLabel: "Rp 200.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-murah-stay",
          destinationId: murahId,
          name: "Basecamp Hemat",
          category: "accommodation",
          priceMin: 100_000,
          priceMax: 120_000,
          priceLabel: "Rp 100.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-murah-trans",
          destinationId: murahId,
          name: "Ojek Hemat",
          category: "transport",
          priceMin: 20_000,
          priceMax: 25_000,
          priceLabel: "Rp 20.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-murah-food",
          destinationId: murahId,
          name: "Warung Hemat",
          category: "food",
          priceMin: 10_000,
          priceMax: 15_000,
          priceLabel: "Rp 10.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const payloadFromGemini = {
      itinerary: {
        title: "Rencana hemat",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId: mahalId,
                destinationName: "Bukit Agak Mahal",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
          {
            day: 2,
            title: "Hari 2",
            items: [
              {
                destinationId: murahId,
                destinationName: "Gunung Murah",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
        ],
      },
      briefing: { grounded: [], general: [], warnings: [] },
      checklist: [],
      checklistItems: [],
      sources: [],
      engine: "gemini" as const,
      model: "gemini-3.5-flash-lite",
    };

    const cards = itineraryService.buildRecommendations(
      budgetContext,
      payloadFromGemini,
    );

    expect(cards.map((card) => card.name)).toEqual([
      "Gunung Murah",
      "Bukit Agak Mahal",
    ]);
    expect(cards[0]?.reasons[0]).toContain("Rp 130.000");
    expect(cards[1]?.reasons[0]).toContain("Rp 200.000");
  });

  it("keeps estimatedCostPerPerson consistent with card cost text when 10 cheap food items crowd supports, and breaks equal ties by id", () => {
    const foodHeavyId = "88888888-8888-4888-a888-000000000001";
    const cheaperId = "88888888-8888-4888-a888-000000000002";
    const tieIdLow = "88888888-8888-4888-a888-0000000000aa";
    const tieIdHigh = "88888888-8888-4888-a888-0000000000zz";

    const tenFoodSupports = Array.from({ length: 10 }, (_, idx) => ({
      id: `food-heavy-${idx + 1}`,
      destinationId: foodHeavyId,
      name: `Warung Padat ${idx + 1}`,
      category: "food",
      priceMin: 10_000,
      priceMax: 15_000,
      priceLabel: "Rp 10.000",
      locationLabel: null,
      verified: true,
    }));

    const rankingContext: AiContext = {
      preference: { rawText: "trip murah", preferLowCost: true },
      destinations: [
        {
          id: foodHeavyId,
          name: "Destinasi Food Padat",
          slug: "dest-food-padat",
          tagline: null,
          images: [],
          province: "Jawa Barat",
          regency: "Bandung",
          difficulty: "ramah-pemula",
          elevationMeters: 1100,
          bestSeason: ["Juli"],
          guideRequired: false,
          description: "Padat kuliner.",
          categories: ["Bukit"],
          estimatedCostPerPerson: 200_000,
        },
        {
          id: cheaperId,
          name: "Destinasi Lebih Hemat",
          slug: "dest-lebih-hemat",
          tagline: null,
          images: [],
          province: "Jawa Tengah",
          regency: "Magelang",
          difficulty: "menengah",
          elevationMeters: 1500,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "Hemat.",
          categories: ["Gunung"],
          estimatedCostPerPerson: 150_000,
        },
      ],
      supports: [
        ...tenFoodSupports,
        {
          id: "sup-cheaper-stay",
          destinationId: cheaperId,
          name: "Basecamp 150k",
          category: "accommodation",
          priceMin: 150_000,
          priceMax: 170_000,
          priceLabel: "Rp 150.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const geminiSwappedPayload = {
      itinerary: {
        title: "Rencana hemat",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId: foodHeavyId,
                destinationName: "Destinasi Food Padat",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
          {
            day: 2,
            title: "Hari 2",
            items: [
              {
                destinationId: cheaperId,
                destinationName: "Destinasi Lebih Hemat",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
        ],
      },
      briefing: { grounded: [], general: [], warnings: [] },
      checklist: [],
      checklistItems: [],
      sources: [],
      engine: "gemini" as const,
      model: "gemini-3.5-flash-lite",
    };

    const ranked = itineraryService.buildRecommendations(
      rankingContext,
      geminiSwappedPayload,
    );
    expect(ranked.map((card) => card.destinationId)).toEqual([
      cheaperId,
      foodHeavyId,
    ]);
    expect(ranked[1]?.reasons[0]).toContain("Rp 200.000");
    expect(ranked[1]?.reasons[0]).not.toContain("total mulai Rp 10.000");

    const tieContext: AiContext = {
      preference: { rawText: "trip murah", preferLowCost: true },
      destinations: [
        {
          id: tieIdHigh,
          name: "Bukit Kembar",
          slug: "bukit-kembar-z",
          tagline: null,
          images: [],
          province: "Jawa Timur",
          regency: "Malang",
          difficulty: "ramah-pemula",
          elevationMeters: 1000,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "Z.",
          categories: ["Bukit"],
          estimatedCostPerPerson: 150_000,
        },
        {
          id: tieIdLow,
          name: "Bukit Kembar",
          slug: "bukit-kembar-a",
          tagline: null,
          images: [],
          province: "Jawa Timur",
          regency: "Malang",
          difficulty: "ramah-pemula",
          elevationMeters: 1000,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "A.",
          categories: ["Bukit"],
          estimatedCostPerPerson: 150_000,
        },
      ],
      supports: [],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const reverseOrderPayload = {
      ...geminiSwappedPayload,
      itinerary: {
        title: "Rencana",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId: tieIdHigh,
                destinationName: "Bukit Kembar",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
          {
            day: 2,
            title: "Hari 2",
            items: [
              {
                destinationId: tieIdLow,
                destinationName: "Bukit Kembar",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
        ],
      },
    };

    const tieCards = itineraryService.buildRecommendations(
      tieContext,
      reverseOrderPayload,
    );
    expect(tieCards.map((card) => card.destinationId)).toEqual([
      tieIdLow,
      tieIdHigh,
    ]);
  });

  it("ranks day-trip budget recommendations #1 using dayCost facilities and excludes accommodation when needsAccommodation is unset", () => {
    const dayCheapId = "99999999-9999-4999-a999-000000000001";
    const dayPricierId = "99999999-9999-4999-a999-000000000002";

    const dayBudgetContext: AiContext = {
      preference: { budgetPerPerson: 750_000 },
      destinations: [
        {
          id: dayCheapId,
          name: "Bukit Harian Hemat",
          slug: "bukit-harian-hemat",
          tagline: null,
          images: [],
          province: "Jawa Tengah",
          regency: "Semarang",
          difficulty: "ramah-pemula",
          elevationMeters: 900,
          bestSeason: ["Juli"],
          guideRequired: false,
          description: "Hemat harian.",
          categories: ["Bukit"],
          estimatedCostPerPerson: 20_000,
        },
        {
          id: dayPricierId,
          name: "Gunung Stay Murah",
          slug: "gunung-stay-murah",
          tagline: null,
          images: [],
          province: "Jawa Timur",
          regency: "Batu",
          difficulty: "menengah",
          elevationMeters: 1600,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "Penginapan murah.",
          categories: ["Gunung"],
          estimatedCostPerPerson: 40_000,
        },
      ],
      supports: [
        {
          id: "sup-day-cheap-food",
          destinationId: dayCheapId,
          name: "Warung Pagi",
          category: "food",
          priceMin: 10_000,
          priceMax: 15_000,
          priceLabel: "Rp 10.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-cheap-trans",
          destinationId: dayCheapId,
          name: "Ojek Pagi",
          category: "transport",
          priceMin: 10_000,
          priceMax: 15_000,
          priceLabel: "Rp 10.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-cheap-stay",
          destinationId: dayCheapId,
          name: "Villa Mewah 500k",
          category: "accommodation",
          priceMin: 500_000,
          priceMax: 600_000,
          priceLabel: "Rp 500.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-pricier-food",
          destinationId: dayPricierId,
          name: "Warung Batu",
          category: "food",
          priceMin: 20_000,
          priceMax: 25_000,
          priceLabel: "Rp 20.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-pricier-trans",
          destinationId: dayPricierId,
          name: "Ojek Batu",
          category: "transport",
          priceMin: 20_000,
          priceMax: 25_000,
          priceLabel: "Rp 20.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-pricier-stay",
          destinationId: dayPricierId,
          name: "Homestay 50k",
          category: "accommodation",
          priceMin: 50_000,
          priceMax: 60_000,
          priceLabel: "Rp 50.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const swappedPayload = {
      itinerary: {
        title: "Rencana harian",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId: dayPricierId,
                destinationName: "Gunung Stay Murah",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
          {
            day: 2,
            title: "Hari 2",
            items: [
              {
                destinationId: dayCheapId,
                destinationName: "Bukit Harian Hemat",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
        ],
      },
      briefing: { grounded: [], general: [], warnings: [] },
      checklist: [],
      checklistItems: [],
      sources: [],
      engine: "gemini" as const,
      model: "gemini-3.5-flash-lite",
    };

    const cards = itineraryService.buildRecommendations(
      dayBudgetContext,
      swappedPayload,
    );

    expect(cards.map((card) => card.destinationId)).toEqual([
      dayCheapId,
      dayPricierId,
    ]);
    expect(cards[0]?.reasons[0]).toContain("Rp 20.000");
    expect(cards[0]?.reasons[0]).not.toContain("Villa Mewah 500k");
  });

  it("ranks accommodation-only destinations behind day-priced ones without showing Homestay or synthetic Rp 70.000 in day-trip mode", () => {
    const stayOnlyId = "abababab-abab-4aba-aaba-000000000001";
    const dayPricedId = "abababab-abab-4aba-aaba-000000000002";

    const mixedContext: AiContext = {
      preference: { budgetPerPerson: 750_000 },
      destinations: [
        {
          id: stayOnlyId,
          name: "Bukit Hanya Inap",
          slug: "bukit-hanya-inap",
          tagline: null,
          images: [],
          province: "Jawa Barat",
          regency: "Garut",
          difficulty: "ramah-pemula",
          elevationMeters: 1100,
          bestSeason: ["Juni"],
          guideRequired: false,
          description: "Hanya homestay.",
          categories: ["Bukit"],
          estimatedCostPerPerson: null,
        },
        {
          id: dayPricedId,
          name: "Gunung Punya Harian",
          slug: "gunung-punya-harian",
          tagline: null,
          images: [],
          province: "Jawa Tengah",
          regency: "Boyolali",
          difficulty: "menengah",
          elevationMeters: 1700,
          bestSeason: ["Juli"],
          guideRequired: false,
          description: "Ada warung & ojek.",
          categories: ["Gunung"],
          estimatedCostPerPerson: 90_000,
        },
      ],
      supports: [
        {
          id: "sup-only-stay",
          destinationId: stayOnlyId,
          name: "Homestay Anggun",
          category: "accommodation",
          priceMin: 200_000,
          priceMax: 250_000,
          priceLabel: "Rp 200.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-food",
          destinationId: dayPricedId,
          name: "Warung Lereng",
          category: "food",
          priceMin: 30_000,
          priceMax: 40_000,
          priceLabel: "Rp 30.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-day-trans",
          destinationId: dayPricedId,
          name: "Ojek Lereng",
          category: "transport",
          priceMin: 60_000,
          priceMax: 70_000,
          priceLabel: "Rp 60.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const swappedPayload = {
      itinerary: {
        title: "Rencana harian",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId: stayOnlyId,
                destinationName: "Bukit Hanya Inap",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
          {
            day: 2,
            title: "Hari 2",
            items: [
              {
                destinationId: dayPricedId,
                destinationName: "Gunung Punya Harian",
                routeId: null,
                activity: "Eksplor",
              },
            ],
          },
        ],
      },
      briefing: { grounded: [], general: [], warnings: [] },
      checklist: [],
      checklistItems: [],
      sources: [],
      engine: "gemini" as const,
      model: "gemini-3.5-flash-lite",
    };

    const cards = itineraryService.buildRecommendations(
      mixedContext,
      swappedPayload,
    );

    expect(cards.map((card) => card.destinationId)).toEqual([
      dayPricedId,
      stayOnlyId,
    ]);
    expect(cards[0]?.reasons[0]).toContain("Rp 90.000");
    const stayOnlyReasons = cards[1]?.reasons.join(" ") ?? "";
    expect(stayOnlyReasons).not.toContain("Homestay");
    expect(stayOnlyReasons).not.toContain("Rp 70.000");
    expect(stayOnlyReasons).not.toContain("Rp 200.000");
  });

  it("includes destination names, cost breakdown, and low-cost phrasing in deterministic summary", () => {
    const destAId = "cdcdcdcd-cdcd-4cdc-acdc-000000000001";
    const destBId = "cdcdcdcd-cdcd-4cdc-acdc-000000000002";

    const richContext: AiContext = {
      preference: {
        rawText: "budgetku 1 juta kemana ya enaknya",
        budgetPerPerson: 1_000_000,
      },
      destinations: [
        {
          ...context.destinations[0]!,
          id: destAId,
          name: "Gunung Bromo",
          slug: "gunung-bromo",
          province: "Jawa Timur",
          estimatedCostPerPerson: 95_000,
        },
        {
          ...context.destinations[0]!,
          id: destBId,
          name: "Gunung Prau",
          slug: "gunung-prau",
          province: "Jawa Tengah",
          estimatedCostPerPerson: 40_000,
        },
      ],
      supports: [
        {
          id: "sup-a-food",
          destinationId: destAId,
          name: "Warung Bromo",
          category: "food",
          priceMin: 35_000,
          priceMax: 50_000,
          priceLabel: "Rp 35.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-a-trans",
          destinationId: destAId,
          name: "Ojek Bromo",
          category: "transport",
          priceMin: 60_000,
          priceMax: 80_000,
          priceLabel: "Rp 60.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-b-food",
          destinationId: destBId,
          name: "Warung Prau",
          category: "food",
          priceMin: 15_000,
          priceMax: 25_000,
          priceLabel: "Rp 15.000",
          locationLabel: null,
          verified: true,
        },
        {
          id: "sup-b-trans",
          destinationId: destBId,
          name: "Ojek Prau",
          category: "transport",
          priceMin: 25_000,
          priceMax: 30_000,
          priceLabel: "Rp 25.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const budgetResult = itineraryService.build(richContext, {
      durationDays: 2,
      budgetPerPerson: 1_000_000,
    });
    expect(budgetResult.itinerary.summary).toContain("Gunung Bromo");
    expect(budgetResult.itinerary.summary).toContain("Gunung Prau");
    expect(budgetResult.itinerary.summary).toContain("Rp 1.000.000");
    expect(budgetResult.itinerary.summary).toContain("Rp 40.000");

    const lowCostResult = itineraryService.build(
      {
        ...richContext,
        preference: { rawText: "budgetku terbatas", preferLowCost: true },
      },
      { durationDays: 2, preferLowCost: true },
    );
    expect(lowCostResult.itinerary.title).toContain("hemat");
    expect(lowCostResult.itinerary.summary).toContain("terjangkau");
    expect(lowCostResult.itinerary.summary).toContain("Gunung Bromo");
    expect(lowCostResult.itinerary.summary).toContain("Gunung Prau");
    expect(lowCostResult.itinerary.summary).toContain("Rp 40.000");
  });

  it("keeps explicitly named destinations at card rank #1 under low-cost queries while sorting remaining cards by lowest cost", () => {
    const mokoId = "dededede-dede-4ded-aded-000000000001";
    const bromoId = "dededede-dede-4ded-aded-000000000002";
    const pindulId = "dededede-dede-4ded-aded-000000000003";
    const sewuId = "dededede-dede-4ded-aded-000000000004";
    const prauId = "dededede-dede-4ded-aded-000000000005";

    const baseCandidates = [
      {
        ...context.destinations[0]!,
        id: pindulId,
        name: "Goa Pindul",
        slug: "goa-pindul",
        province: "DI Yogyakarta",
        estimatedCostPerPerson: 190_000,
      },
      {
        ...context.destinations[0]!,
        id: sewuId,
        name: "Air Terjun Tumpak Sewu",
        slug: "tumpak-sewu",
        province: "Jawa Timur",
        estimatedCostPerPerson: 195_000,
      },
      {
        ...context.destinations[0]!,
        id: prauId,
        name: "Gunung Prau",
        slug: "gunung-prau",
        province: "Jawa Tengah",
        estimatedCostPerPerson: 210_000,
      },
    ];

    const mokoContext: AiContext = {
      preference: {
        rawText: "trip murah ke bukit moko",
        preferLowCost: true,
      },
      destinations: [
        {
          ...context.destinations[0]!,
          id: mokoId,
          name: "Bukit Moko",
          slug: "bukit-moko",
          province: "Jawa Barat",
          estimatedCostPerPerson: null,
          isExplicit: true,
        },
        ...baseCandidates,
      ],
      supports: [],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };
    const mokoPayload = itineraryService.build(
      mokoContext,
      mokoContext.preference,
    );
    const mokoCards = itineraryService.buildRecommendations(
      mokoContext,
      mokoPayload,
    );
    expect(mokoCards.map((card) => card.name)).toEqual([
      "Bukit Moko",
      "Goa Pindul",
      "Air Terjun Tumpak Sewu",
    ]);

    const bromoContext: AiContext = {
      preference: {
        rawText: "trip murah ke bromo",
        preferLowCost: true,
      },
      destinations: [
        ...baseCandidates,
        {
          ...context.destinations[0]!,
          id: bromoId,
          name: "Gunung Bromo",
          slug: "gunung-bromo",
          province: "Jawa Timur",
          estimatedCostPerPerson: 925_000,
        },
      ],
      supports: [
        {
          id: "sup-bromo-jeep",
          destinationId: bromoId,
          name: "Jeep Bromo",
          category: "transport",
          priceMin: 650_000,
          priceMax: 750_000,
          priceLabel: "Rp 650.000",
          locationLabel: null,
          verified: true,
        },
      ],
      routes: [],
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };
    const bromoPayload = itineraryService.build(
      bromoContext,
      bromoContext.preference,
    );
    const bromoCards = itineraryService.buildRecommendations(
      bromoContext,
      bromoPayload,
    );
    expect(bromoCards.map((card) => card.name)).toEqual([
      "Gunung Bromo",
      "Goa Pindul",
      "Air Terjun Tumpak Sewu",
    ]);
  });

  it("allocates 3 grounded non-empty days for 1 explicit destination without bogus 'hari bebas' warning", () => {
    const explicitContext: AiContext = {
      ...context,
      preference: { destinationIds: [destinationId], durationDays: 3 },
      destinations: [
        {
          ...context.destinations[0]!,
          accessPoint: "Pos Ranupani",
          accessDescription: "Jalan beraspal hingga pos",
          accessDuration: "2 jam",
          accessTransport: ["Jeep", "Ojek"],
        },
      ],
    };

    const result = itineraryService.build(explicitContext, {
      destinationIds: [destinationId],
      durationDays: 3,
    });

    expect(result.itinerary.days).toHaveLength(3);
    for (const day of result.itinerary.days) {
      expect(day.title).not.toBe("Hari bebas");
      expect(day.items.length).toBeGreaterThan(0);
      expect(day.items[0]?.destinationId).toBe(destinationId);
    }
    expect(
      result.itinerary.days.some((day) =>
        day.items.some((item) => item.routeId === routeId),
      ),
    ).toBe(true);
    expect(
      result.itinerary.days.some((day) =>
        day.items.some((item) => (item.supportIds?.length ?? 0) > 0),
      ),
    ).toBe(true);
    expect(result.briefing.warnings.join(" ")).not.toContain(
      "hari sisanya perlu ditambah manual",
    );
  });

  it("emits geographic distance warning for cross-province destinations > 150 km apart", () => {
    const secondId = "99999999-9999-4999-a999-999999999999";
    const geoContext: AiContext = {
      ...context,
      preference: { destinationIds: [destinationId, secondId], durationDays: 2 },
      destinations: [
        {
          ...context.destinations[0]!,
          name: "Gunung Bromo",
          province: "Jawa Timur",
          latitude: -7.9425,
          longitude: 112.953,
        },
        {
          ...context.destinations[0]!,
          id: secondId,
          name: "Gunung Rinjani",
          slug: "gunung-rinjani",
          province: "Nusa Tenggara Barat",
          latitude: -8.4113,
          longitude: 116.4573,
        },
      ],
    };

    const result = itineraryService.build(geoContext, {
      destinationIds: [destinationId, secondId],
      durationDays: 2,
    });

    expect(result.briefing.warnings.join(" ")).toMatch(/km/i);
    expect(result.briefing.warnings.join(" ")).toContain("lintas provinsi");
    expect(result.itinerary.summary).toMatch(/waktu tempuh/i);
  });

  it("evaluates startDate against bestSeason (in-season vs off-season)", () => {
    const inSeason = itineraryService.build(context, {
      destinationIds: [destinationId],
      durationDays: 1,
      startDate: "2026-06-15",
    });
    expect(inSeason.briefing.grounded.join(" ")).toContain("Juni");
    expect(inSeason.briefing.grounded.join(" ")).toContain("sesuai musim terbaik");

    const offSeason = itineraryService.build(context, {
      destinationIds: [destinationId],
      durationDays: 1,
      startDate: "2026-01-15",
    });
    expect(offSeason.briefing.warnings.join(" ")).toContain("Januari");
    expect(offSeason.briefing.warnings.join(" ")).toContain("di luar musim terbaik");
  });

  it("evaluates budget overrun and within-budget with peopleCount", () => {
    const overrun = itineraryService.build(context, {
      destinationIds: [destinationId],
      durationDays: 2,
      peopleCount: 3,
      budgetPerPerson: 100000,
      needsAccommodation: true,
      needsTransport: true,
    });
    expect(overrun.briefing.general.join(" ")).toContain("untuk 3 orang");
    expect(overrun.briefing.warnings.join(" ")).toContain("melebihi budget");

    const within = itineraryService.build(context, {
      destinationIds: [destinationId],
      durationDays: 2,
      peopleCount: 2,
      budgetPerPerson: 2000000,
      needsAccommodation: true,
      needsTransport: true,
    });
    expect(within.briefing.general.join(" ")).toContain("untuk 2 orang");
    expect(within.briefing.warnings.join(" ")).not.toContain("melebihi budget");
  });

  it("uses ai-v10 cache prefix to invalidate older cached rows", async () => {
    const { aiRepository } = await import("../../src/repositories/AiRepository");
    const findRecentSpy = vi
      .spyOn(aiRepository, "findRecent")
      .mockResolvedValue(undefined);
    const countSinceSpy = vi
      .spyOn(aiRepository, "countSince")
      .mockResolvedValue(0);
    const saveSpy = vi
      .spyOn(aiRepository, "save")
      .mockResolvedValue({} as never);
    const { aiRetrieval } = await import("../../src/services/ai/RetrievalService");
    vi.spyOn(aiRetrieval, "build").mockResolvedValue({
      ...context,
      preference: {
        ...context.preference,
        durationDays: 1,
        peopleCount: 1,
        budgetPerPerson: 500000,
      },
    });
    vi.spyOn(geminiService, "generate").mockResolvedValue(null);
    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValue({
      apiKey: null,
      model: AppConfig.load().aiModel,
    });

    await aiService.generate("11111111-1111-4111-a111-111111111111", {
      destinationIds: [destinationId],
      durationDays: 2,
      startDate: "2026-06-15",
      peopleCount: 2,
    });

    expect(findRecentSpy).toHaveBeenCalledTimes(1);
    expect(countSinceSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const firstHash = saveSpy.mock.calls[0]?.[0]?.requestHash;
    expect(firstHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects mismatched or duplicate days, unknown explicit destinationId, and unverified grounded prose", async () => {
    const { aiPayloadValidator } = await import(
      "../../src/services/ai/AiPayloadValidator"
    );

    const baseRaw = {
      itinerary: {
        title: "Trip Test",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId,
                destinationName: "Gunung Bromo",
                routeId,
                supportIds: [supportId],
                activity: "Mendaki",
              },
            ],
          },
        ],
      },
      briefing: {
        grounded: ["Klaim halusinasi bebas LLM"],
        general: ["Bawa jas hujan"],
        warnings: [],
      },
      checklist: ["Jaket"],
    };

    // 3-day explicit request cannot pass with 1 day
    expect(
      aiPayloadValidator.validate(
        baseRaw,
        { ...context, preference: { ...context.preference, durationDays: 3 } },
        "gemini",
      ),
    ).toBeNull();

    // Duplicate day numbers [1, 1] rejected
    expect(
      aiPayloadValidator.validate(
        {
          ...baseRaw,
          itinerary: {
            ...baseRaw.itinerary,
            days: [baseRaw.itinerary.days[0], baseRaw.itinerary.days[0]],
          },
        },
        { ...context, preference: { ...context.preference, durationDays: 2 } },
        "gemini",
      ),
    ).toBeNull();

    // Unknown destinationId in explicit request triggers fallback instead of keeping catalog refs
    expect(
      aiPayloadValidator.validate(
        {
          ...baseRaw,
          itinerary: {
            ...baseRaw.itinerary,
            days: [
              {
                day: 1,
                title: "Hari 1",
                items: [
                  {
                    destinationId: "dest-unknown",
                    destinationName: "Tempat Fiktif",
                    routeId,
                    supportIds: [supportId],
                    activity: "Eksplor",
                  },
                ],
              },
            ],
          },
        },
        { ...context, preference: { ...context.preference, durationDays: 1 } },
        "gemini",
      ),
    ).toBeNull();

    // Verified payload replaces LLM grounded prose with catalog-verified facts
    const valid = aiPayloadValidator.validate(
      baseRaw,
      { ...context, preference: { ...context.preference, durationDays: 1 } },
      "gemini",
    );
    expect(valid).not.toBeNull();
    expect(valid!.briefing.grounded.join(" ")).not.toContain(
      "Klaim halusinasi bebas LLM",
    );
    expect(valid!.briefing.grounded.join(" ")).toContain("Gunung Uji");
  });

  it("parses full English months, checks raw Haversine > 150 km, and follows scheduled itinerary order", () => {
    const destA = {
      ...context.destinations[0]!,
      id: "dest-a",
      name: "Puncak A",
      province: "Jawa Timur",
      bestSeason: ["January - February"],
      latitude: -7.9425,
      longitude: 112.953,
    };
    // ~150.4 km north-east (same province, raw > 150)
    const destB = {
      ...context.destinations[0]!,
      id: "dest-b",
      name: "Puncak B",
      province: "Jawa Timur",
      bestSeason: ["January - February"],
      latitude: -6.5895,
      longitude: 112.953,
    };
    const destC = {
      ...context.destinations[0]!,
      id: "dest-c",
      name: "Puncak C",
      province: "Jawa Timur",
      bestSeason: ["January - February"],
      latitude: -7.9425,
      longitude: 112.953,
    };

    const checked = itineraryService.applyPostReasoningChecks(
      {
        itinerary: {
          title: "Urutan Jadwal",
          summary: "Trip ringkas.",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                { destinationId: "dest-a", destinationName: "Puncak A", activity: "A" },
              ],
            },
            {
              day: 2,
              title: "Hari 2",
              items: [
                { destinationId: "dest-c", destinationName: "Puncak C", activity: "C" },
              ],
            },
            {
              day: 3,
              title: "Hari 3",
              items: [
                { destinationId: "dest-b", destinationName: "Puncak B", activity: "B" },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: [],
        checklistItems: [],
        sources: [],
        engine: "deterministic",
        model: null,
      },
      {
        ...context,
        destinations: [destA, destB, destC],
      },
      {
        destinationIds: ["dest-a", "dest-b", "dest-c"],
        durationDays: 3,
        startDate: "2026-02-10",
      },
    );

    // Scheduled leg is A->C (~0 km), then C->B (~150.4 km > 150)
    expect(checked.briefing.grounded.join(" ")).toContain("sesuai musim terbaik");
    expect(checked.briefing.warnings.join(" ")).toContain("Puncak C ke Puncak B");
    expect(checked.briefing.warnings.join(" ")).not.toContain("Puncak A ke Puncak B");
  });

  it("keeps Gemini checklist-derived prices out of briefing.grounded during post-processing", async () => {
    const { aiPayloadValidator } = await import(
      "../../src/services/ai/AiPayloadValidator"
    );
    const llmPayload = {
      itinerary: {
        title: "Trip Uji",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId,
                destinationName: "Gunung Uji",
                routeId,
                supportIds: [supportId],
                activity: "Mendaki",
              },
            ],
          },
        ],
      },
      briefing: {
        grounded: ["Klaim harga bebas LLM Rp9.999.999"],
        general: [],
        warnings: [],
      },
      checklist: ["Sewa Helikopter"],
      checklistItems: [
        {
          name: "Sewa Helikopter",
          category: "biaya",
          estimatedCost: 7777777,
        },
      ],
    };

    const validated = aiPayloadValidator.validate(
      llmPayload,
      { ...context, preference: { ...context.preference, durationDays: 1 } },
      "gemini",
    );
    expect(validated).not.toBeNull();

    const result = itineraryService.applyPostReasoningChecks(
      validated!,
      context,
      {
        destinationIds: [destinationId],
        durationDays: 1,
        peopleCount: 1,
        budgetPerPerson: 500000,
      },
    );

    expect(result.briefing.grounded.join(" ")).not.toContain("7.777.777");
    expect(result.briefing.grounded.join(" ")).not.toContain("9.999.999");
    expect(result.briefing.grounded.join(" ")).toContain("fasilitas katalog");
    expect(result.briefing.general.join(" ")).toContain("7.777.777");
    expect(result.briefing.warnings.join(" ")).toContain("melebihi budget");
  });

  it("AiService.generate keeps fabricated Gemini checklist prices out of briefing.grounded", async () => {
    const { aiRepository } = await import("../../src/repositories/AiRepository");
    vi.spyOn(aiRepository, "findRecent").mockResolvedValue(undefined);
    vi.spyOn(aiRepository, "countSince").mockResolvedValue(0);
    vi.spyOn(aiRepository, "save").mockResolvedValue({} as never);
    const { aiRetrieval } = await import("../../src/services/ai/RetrievalService");
    vi.spyOn(aiRetrieval, "build").mockResolvedValue({
      ...context,
      preference: {
        ...context.preference,
        durationDays: 1,
        peopleCount: 1,
        budgetPerPerson: 500000,
      },
    });
    vi.spyOn(settingsService, "getGeminiConfig").mockResolvedValue({
      apiKey: "AIzaTestKey",
      model: "gemini-3.5-flash-lite",
      source: "db",
    });
    vi.spyOn(geminiService, "generate").mockResolvedValue({
      itinerary: {
        title: "Trip Uji",
        summary: "Ringkasan",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId,
                destinationName: "Gunung Uji",
                routeId,
                supportIds: [supportId],
                activity: "Mendaki",
              },
            ],
          },
        ],
      },
      briefing: {
        grounded: ["Gunung Uji (Jawa Timur, tingkat menengah)."],
        general: [],
        warnings: [],
      },
      checklist: ["Sewa Helikopter"],
      checklistItems: [
        {
          name: "Sewa Helikopter",
          category: "biaya",
          estimatedCost: 8888888,
        },
      ],
      sources: [{ type: "destination", id: destinationId, label: "Gunung Uji" }],
      engine: "gemini",
      model: "gemini-3.5-flash-lite",
    });

    const result = await aiService.generate(
      "11111111-1111-4111-a111-111111111111",
      {
        destinationIds: [destinationId],
        durationDays: 1,
        peopleCount: 1,
        budgetPerPerson: 500000,
      },
    );

    expect(result.briefing.grounded.join(" ")).not.toContain("8.888.888");
    expect(result.briefing.grounded.join(" ")).not.toContain("9.178.888");
    expect(result.briefing.grounded.join(" ")).toContain("fasilitas katalog");
    expect(result.briefing.general.join(" ")).toContain("9.178.888");
    expect(result.briefing.warnings.join(" ")).toContain("melebihi budget");
  });

  it("enriches deterministic itinerary and validator grounded facts with SIMAKSI data", () => {
    const first = context.destinations[0]!;
    const simaksiContext: AiContext = {
      ...context,
      destinations: [
        {
          ...first,
          simaksi: {
            required: true,
            url: "https://booking.bromotenggersemeru.org/",
            provider: "BBTNBTS",
            feeWeekday: 29000,
            feeWeekend: 34000,
            quotaInfo: "Kuota 2500/hari",
            requirements: ["KTP asli", "Surat sehat"],
            notes: null,
            verifiedAt: null,
          },
        },
      ],
    };

    const det = itineraryService.build(simaksiContext, { durationDays: 1 });
    expect(det.checklistItems.some((i) => i.name.includes("Tiket / SIMAKSI") && i.estimatedCost === 29000)).toBe(true);
    expect(det.checklistItems.some((i) => i.name.includes("Daftar SIMAKSI") && i.category === "administrasi")).toBe(true);
    expect(det.briefing.grounded.join(" ")).toContain("BBTNBTS");
    expect(det.briefing.warnings.join(" ")).toContain("SIMAKSI");

    const validated = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Uji",
          summary: "Ringkas",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: "Gunung Uji",
                  routeId: null,
                  activity: "Pendakian",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: ["KTP"],
      },
      simaksiContext,
      "gemini",
      "gemini-3.5-flash-lite",
    );
    expect(validated?.briefing.grounded.join(" ")).toContain("Izin/SIMAKSI Gunung Uji");
    expect(validated?.briefing.grounded.join(" ")).toContain("https://booking.bromotenggersemeru.org/");
  });

  it("resolves catalog SIMAKSI fee by startDate (including weekday=0) in both fallback and Gemini validator", () => {
    const simaksi = {
      required: true,
      url: "https://booking.bromotenggersemeru.org/",
      provider: "BBTNBTS",
      feeWeekday: 0,
      feeWeekend: 50000,
      quotaInfo: "Kuota online",
      requirements: ["KTP asli"],
      notes: null,
      verifiedAt: null,
    };

    expect(resolveCatalogSimaksiFee(simaksi, "2026-12-04")).toBe(0); // Friday
    expect(resolveCatalogSimaksiFee(simaksi, "2026-12-05")).toBe(50000); // Saturday
    expect(resolveCatalogSimaksiFee(simaksi, undefined)).toBe(50000);

    const first = context.destinations[0]!;
    const simaksiContext: AiContext = {
      ...context,
      preference: { startDate: "2026-12-05" },
      destinations: [{ ...first, simaksi }],
    };

    const detWeekend = itineraryService.build(simaksiContext, {
      durationDays: 1,
      startDate: "2026-12-05",
    });
    const detFeeWeekend = detWeekend.checklistItems.find((i) =>
      i.name.includes("Tiket / SIMAKSI"),
    );
    expect(detFeeWeekend?.estimatedCost).toBe(50000);

    const detWeekday = itineraryService.build(
      { ...simaksiContext, preference: { startDate: "2026-12-04" } },
      { durationDays: 1, startDate: "2026-12-04" },
    );
    const detFeeWeekday = detWeekday.checklistItems.find((i) =>
      i.name.includes("Tiket / SIMAKSI"),
    );
    expect(detFeeWeekday?.estimatedCost).toBe(0);

    const validated = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Uji",
          summary: "Ringkas",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: "Gunung Uji",
                  routeId: null,
                  activity: "Pendakian",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklistItems: [
          {
            name: "Tiket / SIMAKSI Gunung Uji",
            category: "biaya",
            estimatedCost: 999999,
            isRequired: true,
          },
        ],
      },
      simaksiContext,
      "gemini",
      "gemini-3.5-flash-lite",
    );
    const reconciledFee = validated?.checklistItems.find((i) =>
      i.name.includes("Tiket / SIMAKSI"),
    );
    expect(reconciledFee?.estimatedCost).toBe(50000);
    expect(
      validated?.checklistItems.some((i) =>
        i.name.includes("Daftar SIMAKSI Gunung Uji"),
      ),
    ).toBe(true);
  });

  it("M1/M2/M4: scopes SIMAKSI to scheduled destinations, dedupes Gemini fees, bounds note <= 300, and uses neutral unverified label", () => {
    const unscheduledId = "99999999-9999-4999-a999-999999999999";
    const first = context.destinations[0]!;
    const longReq = "Surat keterangan sehat resmi dari puskesmas atau klinik maksimal H-3 keberangkatan pendakian gunung nasional";
    const multiContext: AiContext = {
      ...context,
      preference: { startDate: "2026-12-05" },
      destinations: [
        {
          ...first,
          simaksi: {
            required: true,
            url: "https://booking.bromotenggersemeru.org/jalur-resmi-pendakian",
            provider: "Balai Besar Taman Nasional Bromo Tengger Semeru Jawa Timur",
            feeWeekday: 29000,
            feeWeekend: 34000,
            quotaInfo: "Kuota online 2500 pendaki/hari wajib booking H-3",
            requirements: [longReq, `${longReq} 2`, `${longReq} 3`],
            notes: null,
            verifiedAt: null,
          },
        },
        {
          ...first,
          id: unscheduledId,
          name: "Gunung Tidak Terjadwal",
          slug: "gunung-tidak-terjadwal",
          simaksi: {
            required: true,
            url: "https://simaksi.unscheduled.go.id/",
            provider: "Pengelola Lain",
            feeWeekday: 150000,
            feeWeekend: 200000,
            quotaInfo: null,
            requirements: ["KTP"],
            notes: null,
            verifiedAt: "2026-12-01T00:00:00.000Z",
          },
        },
      ],
    };

    const validated = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Uji",
          summary: "Ringkas",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: "Gunung Uji",
                  routeId: null,
                  activity: "Pendakian",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklistItems: [
          {
            name: "Biaya SIMAKSI",
            category: "biaya",
            estimatedCost: 75000,
            isRequired: true,
          },
          {
            name: "Izin SIMAKSI",
            category: "administrasi",
            estimatedCost: null,
            isRequired: true,
          },
        ],
      },
      multiContext,
      "gemini",
      "gemini-3.5-flash-lite",
    );

    expect(validated).not.toBeNull();
    // Unscheduled destination must not appear in checklist
    expect(
      validated!.checklistItems.some((i) =>
        i.name.includes("Gunung Tidak Terjadwal"),
      ),
    ).toBe(false);
    // Gemini's duplicate "Biaya SIMAKSI" and "Izin SIMAKSI" must be stripped
    expect(
      validated!.checklistItems.filter((i) => i.category === "biaya"),
    ).toHaveLength(1);
    expect(
      validated!.checklistItems.filter((i) => i.category === "administrasi"),
    ).toHaveLength(1);
    // All notes <= 300 chars and pass createPlanSchema
    for (const item of validated!.checklistItems) {
      if (item.note) expect(item.note.length).toBeLessThanOrEqual(300);
    }
    const planCheck = createPlanSchema.safeParse({
      title: "Rencana Uji",
      startDate: "2026-12-05",
      endDate: "2026-12-06",
      peopleCount: 1,
      totalBudget: 34000,
      originProvince: "Jawa Timur",
      note: "",
      summary: validated!.itinerary.summary,
      engine: "gemini",
      destinationIds: [destinationId],
      briefing: validated!.briefing,
      days: validated!.itinerary.days,
      sources: validated!.sources,
      checklist: validated!.checklistItems,
      checklistReady: false,
    });
    expect(planCheck.success).toBe(true);

    // Unverified portal uses neutral label in both validator & deterministic builder
    expect(validated!.briefing.grounded.join(" ")).toContain(
      "Tautan SIMAKSI (belum diverifikasi) Gunung Uji: https://booking.bromotenggersemeru.org/jalur-resmi-pendakian",
    );
    expect(validated!.briefing.grounded.join(" ")).not.toContain("Portal resmi SIMAKSI");

    const detUnverified = itineraryService.build(
      { ...multiContext, destinations: [multiContext.destinations[0]!] },
      { durationDays: 1 },
    );
    expect(detUnverified.briefing.grounded.join(" ")).toContain(
      "Tautan SIMAKSI (belum diverifikasi) Gunung Uji:",
    );
  });

  it("AiService.generate() enriches short Gemini checklist only for scheduled destinations", async () => {
    const unscheduledId = "88888888-8888-4888-a888-888888888888";
    const first = context.destinations[0]!;
    const twoDestContext: AiContext = {
      ...context,
      preference: { durationDays: 1 },
      destinations: [
        {
          ...first,
          simaksi: {
            required: true,
            url: "https://booking.gununguji.id/",
            provider: "Pengelola Uji",
            feeWeekday: 10000,
            feeWeekend: 10000,
            quotaInfo: null,
            requirements: [],
            notes: null,
            verifiedAt: "2026-12-01T00:00:00.000Z",
          },
        },
        {
          ...first,
          id: unscheduledId,
          name: "Gunung Luar Jadwal",
          slug: "gunung-luar-jadwal",
          simaksi: {
            required: true,
            url: "https://booking.luarjadwal.id/",
            provider: "Pengelola Luar",
            feeWeekday: 90000,
            feeWeekend: 90000,
            quotaInfo: null,
            requirements: [],
            notes: null,
            verifiedAt: "2026-12-01T00:00:00.000Z",
          },
        },
      ],
    };

    vi.spyOn(
      (await import("../../src/services/ai/RetrievalService")).aiRetrieval,
      "build",
    ).mockResolvedValueOnce(twoDestContext);
    vi.spyOn(
      (await import("../../src/repositories/AiRepository")).aiRepository,
      "countSince",
    ).mockResolvedValueOnce(0);
    vi.spyOn(
      (await import("../../src/repositories/AiRepository")).aiRepository,
      "save",
    ).mockResolvedValueOnce({} as never);

    vi.spyOn(geminiService, "generate").mockResolvedValueOnce({
      itinerary: {
        title: "Rencana Uji",
        summary: "Satu destinasi",
        days: [
          {
            day: 1,
            title: "Hari 1",
            items: [
              {
                destinationId,
                destinationName: "Gunung Uji",
                routeId: null,
                activity: "Pendakian",
              },
            ],
          },
        ],
      },
      briefing: { grounded: [], general: [], warnings: [] },
      checklist: ["Air minum"],
      checklistItems: [
        {
          name: "Air minum",
          category: "perlengkapan",
          estimatedCost: 15000,
          isRequired: true,
        },
      ],
      sources: [{ type: "destination", id: destinationId, label: "Gunung Uji" }],
      engine: "gemini",
      model: "gemini-3.5-flash-lite",
    });

    const result = await aiService.generate(
      "11111111-1111-4111-a111-111111111111",
      { durationDays: 1 },
      { refresh: true },
    );

    expect(
      result.checklistItems.some((i) => i.name.includes("Gunung Uji")),
    ).toBe(true);
    expect(
      result.checklistItems.some((i) => i.name.includes("Gunung Luar Jadwal")),
    ).toBe(false);
    expect(
      result.checklistItems.some((i) => i.estimatedCost === 90000),
    ).toBe(false);
  });

  it("keeps briefing.grounded <= 600 chars with intact 500-char URL on its own line and passes createPlanSchema", () => {
    const longName = "Gunung ".padEnd(120, "A");
    const longProvider = "Balai Besar ".padEnd(160, "B");
    const longQuota = "Kuota ".padEnd(240, "C");
    const longUrl = `https://booking.bromotenggersemeru.org/${"x".repeat(461)}`;
    expect(longUrl.length).toBe(500);

    const first = context.destinations[0]!;
    const maxContext: AiContext = {
      ...context,
      destinations: [
        {
          ...first,
          name: longName,
          simaksi: {
            required: true,
            url: longUrl,
            provider: longProvider,
            feeWeekday: 29000,
            feeWeekend: 34000,
            quotaInfo: longQuota,
            requirements: ["KTP"],
            notes: null,
            verifiedAt: "2026-12-01T00:00:00.000Z",
          },
        },
      ],
    };

    const det = itineraryService.build(maxContext, { durationDays: 1 });
    for (const line of det.briefing.grounded) {
      expect(line.length).toBeLessThanOrEqual(600);
    }
    expect(det.briefing.grounded.some((l) => l.includes(longUrl))).toBe(true);

    const detPlan = createPlanSchema.safeParse({
      title: "Rencana Maks",
      startDate: "2026-12-05",
      endDate: "2026-12-06",
      peopleCount: 1,
      totalBudget: 34000,
      originProvince: "Jawa Timur",
      note: "",
      summary: det.itinerary.summary,
      engine: "deterministic",
      destinationIds: [destinationId],
      briefing: det.briefing,
      days: det.itinerary.days,
      sources: det.sources,
      checklist: det.checklistItems,
      checklistReady: false,
    });
    expect(detPlan.success).toBe(true);

    const val = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Uji Maks",
          summary: "Ringkas",
          days: [
            {
              day: 1,
              title: "Hari 1",
              items: [
                {
                  destinationId,
                  destinationName: longName,
                  routeId: null,
                  activity: "Pendakian",
                },
              ],
            },
          ],
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: ["KTP"],
      },
      maxContext,
      "gemini",
      "gemini-3.5-flash-lite",
    );
    expect(val).not.toBeNull();
    for (const line of val!.briefing.grounded) {
      expect(line.length).toBeLessThanOrEqual(600);
    }
    expect(val!.briefing.grounded.some((l) => l.includes(longUrl))).toBe(true);

    const valPlan = createPlanSchema.safeParse({
      title: "Rencana Val Maks",
      startDate: "2026-12-05",
      endDate: "2026-12-06",
      peopleCount: 1,
      totalBudget: 34000,
      originProvince: "Jawa Timur",
      note: "",
      summary: val!.itinerary.summary,
      engine: "gemini",
      destinationIds: [destinationId],
      briefing: val!.briefing,
      days: val!.itinerary.days,
      sources: val!.sources,
      checklist: val!.checklistItems,
      checklistReady: false,
    });
    expect(valPlan.success).toBe(true);
  });

  it("menjaga batas 30 baris briefing.grounded dan mempertahankan URL SIMAKSI saat 7 destinasi x 3 fasilitas + rute + post-reasoning", () => {
    const denseDestinations = Array.from({ length: 7 }, (_, idx) => ({
      id: `11111111-1111-4111-a111-11111111110${idx + 1}`,
      name: `Gunung Padat ${idx + 1}`,
      slug: `gunung-padat-${idx + 1}`,
      tagline: `Puncak padat ${idx + 1}`,
      images: ["https://example.test/gunung.jpg"],
      province: idx % 2 === 0 ? "Jawa Timur" : "Jawa Tengah",
      regency: `Kabupaten ${idx + 1}`,
      difficulty: "menengah" as const,
      elevationMeters: 2400 + idx * 100,
      bestSeason: ["Juli", "Agustus"],
      guideRequired: false,
      description: `Destinasi padat ${idx + 1}.`,
      categories: ["Gunung", "Hiking"],
      simaksi: {
        required: true,
        url: `https://booking.example.id/simaksi-${idx + 1}`,
        provider: `Balai Taman Nasional ${idx + 1}`,
        feeWeekday: 20000,
        feeWeekend: 30000,
        quotaInfo: "150 pendaki/hari",
        requirements: ["KTP"],
        notes: null,
        verifiedAt: "2026-01-10T00:00:00Z",
      },
    }));

    const denseRoutes = denseDestinations.map((dest, idx) => ({
      id: `22222222-2222-4222-a222-22222222220${idx + 1}`,
      destinationId: dest.id,
      name: `Jalur Utama ${idx + 1}`,
      status: "open" as const,
      totalDistanceKm: 8 + idx,
      totalGainMeters: 900 + idx * 50,
      estimatedDurationMinutes: 300,
    }));

    const denseSupports = denseDestinations.flatMap((dest, dIdx) =>
      (["penginapan", "makanan", "transportasi"] as const).map(
        (category, sIdx) => ({
          id: `33333333-3333-4333-a333-33333333${String(dIdx * 3 + sIdx + 1).padStart(4, "0")}`,
          destinationId: dest.id,
          category,
          name: `Layanan ${dIdx + 1}-${sIdx + 1}`,
          priceLabel: "Rp 50.000",
          priceMin: 50000,
          priceMax: 100000,
          unit: "paket",
        }),
      ),
    );

    const denseContext: AiContext = {
      ...context,
      preference: {
        days: 7,
        startDate: "2026-07-04",
        peopleCount: 2,
        budgetPerPerson: 250000,
        needsAccommodation: true,
        destinationIds: denseDestinations.map((d) => d.id),
      },
      destinations: denseDestinations,
      routes: denseRoutes,
      supports: denseSupports,
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const det = itineraryService.build(denseContext);
    expect(det.briefing.grounded.length).toBeLessThanOrEqual(30);
    expect(det.briefing.general.length).toBeLessThanOrEqual(30);
    expect(det.briefing.warnings.length).toBeLessThanOrEqual(30);
    for (const dest of denseDestinations) {
      expect(
        det.briefing.grounded.some((l) => l.includes(dest.simaksi!.url!)),
      ).toBe(true);
    }
    for (const line of [
      ...det.briefing.grounded,
      ...det.briefing.general,
      ...det.briefing.warnings,
    ]) {
      expect(line.length).toBeLessThanOrEqual(600);
    }

    const detPlan = createPlanSchema.safeParse({
      title: det.itinerary.title,
      startDate: "2026-07-04",
      endDate: "2026-07-10",
      peopleCount: 2,
      totalBudget: 250000,
      originProvince: "Jawa Timur",
      note: "",
      summary: det.itinerary.summary,
      engine: "deterministic",
      destinationIds: denseDestinations.map((d) => d.id),
      briefing: det.briefing,
      days: det.itinerary.days,
      sources: det.sources,
      checklist: det.checklistItems,
      checklistReady: false,
    });
    expect(detPlan.success).toBe(true);

    const validated = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Rencana Padat 7 Hari",
          summary: "Ringkasan padat.",
          days: denseDestinations.map((dest, idx) => ({
            day: idx + 1,
            title: `Hari ${idx + 1}`,
            items: [
              {
                destinationId: dest.id,
                destinationName: dest.name,
                routeId: denseRoutes[idx]!.id,
                activity: "Pendakian",
              },
            ],
          })),
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: ["KTP"],
      },
      denseContext,
      "gemini",
      "gemini-3.5-flash-lite",
    );
    expect(validated).not.toBeNull();
    const postChecked = itineraryService.applyPostReasoningChecks(
      validated!,
      denseContext,
      denseContext.preference,
    );
    expect(postChecked.briefing.grounded.length).toBeLessThanOrEqual(30);
    for (const dest of denseDestinations) {
      expect(
        postChecked.briefing.grounded.some((l) =>
          l.includes(dest.simaksi!.url!),
        ),
      ).toBe(true);
    }

    const valPlan = createPlanSchema.safeParse({
      title: postChecked.itinerary.title,
      startDate: "2026-07-04",
      endDate: "2026-07-10",
      peopleCount: 2,
      totalBudget: 250000,
      originProvince: "Jawa Timur",
      note: "",
      summary: postChecked.itinerary.summary,
      engine: "gemini",
      destinationIds: denseDestinations.map((d) => d.id),
      briefing: postChecked.briefing,
      days: postChecked.itinerary.days,
      sources: postChecked.sources,
      checklist: postChecked.checklistItems,
      checklistReady: false,
    });
    expect(valPlan.success).toBe(true);
  });

  it("menjaga batas 30 baris briefing.warnings saat attachLiveBmkgWarnings dan attachQueryNotice dijalankan", async () => {
    const base = itineraryService.build(context);
    const fullWarnings = Array.from(
      { length: 30 },
      (_, idx) => `Peringatan awal #${idx + 1}: ${"x".repeat(620)}`,
    );
    const crowdedPayload = {
      ...base,
      briefing: {
        ...base.briefing,
        warnings: fullWarnings,
      },
    };

    const noticeResult = aiService.attachQueryNotice(crowdedPayload, {
      ...context,
      queryMatched: false,
      unmatchedTerms: ["Gunung Misterius"],
      invalidDestinationIds: ["99999999-9999-4999-a999-999999999999"],
    });
    expect(noticeResult.briefing.warnings.length).toBeLessThanOrEqual(30);
    for (const w of noticeResult.briefing.warnings) {
      expect(w.length).toBeLessThanOrEqual(600);
    }

    const bmkgSpy = vi.spyOn(bmkgService, "getAlertsFeed").mockResolvedValue({
      fetchedAt: "2026-07-04T00:00:00Z",
      items: [
        {
          id: "bmkg-1",
          kind: "weather",
          title: "Peringatan Cuaca BMKG",
          body: `Hujan lebat di Gunung Uji ${"y".repeat(620)}`,
          severity: "high",
          issuedAt: "2026-07-04T00:00:00Z",
          sourceUrl: "https://bmkg.go.id",
        },
        {
          id: "bmkg-2",
          kind: "quake",
          title: "Info Gempa BMKG",
          body: "Gempa M4.5 dirasakan ringan. Sumber: BMKG",
          severity: "medium",
          issuedAt: "2026-07-04T00:00:00Z",
          sourceUrl: "https://bmkg.go.id",
        },
      ],
    });

    try {
      const enriched = await aiService.attachLiveBmkgWarnings(
        noticeResult,
        context,
      );
      expect(enriched.briefing.warnings.length).toBe(30);
      for (const w of enriched.briefing.warnings) {
        expect(w.length).toBeLessThanOrEqual(600);
      }
      expect(
        enriched.briefing.warnings.some((w) =>
          w.startsWith("Peringatan Cuaca BMKG:"),
        ),
      ).toBe(true);
      expect(
        enriched.briefing.warnings.some((w) =>
          w.startsWith("Info Gempa BMKG:"),
        ),
      ).toBe(true);
    } finally {
      bmkgSpy.mockRestore();
    }
  });

  it("menginvalidasi cache ai-v11 lama dan menghitung ulang dengan hash ai-v12 saat generate()", async () => {
    const { aiRepository } = await import(
      "../../src/repositories/AiRepository"
    );
    const { aiRetrieval } = await import(
      "../../src/services/ai/RetrievalService"
    );

    const input = {
      destinationIds: [destinationId],
      durationDays: 1,
      startDate: "2026-07-04",
      peopleCount: 2,
      budgetPerPerson: 250000,
    };
    const legacyV11Hash = createHash("sha256")
      .update("ai-v11:")
      .update(JSON.stringify(input, Object.keys(input).sort()))
      .digest("hex");
    const expectedV12Hash = createHash("sha256")
      .update("ai-v12:")
      .update(JSON.stringify(input, Object.keys(input).sort()))
      .digest("hex");

    const contextWithSimaksi: AiContext = {
      ...context,
      preference: input,
      destinations: [
        {
          ...context.destinations[0]!,
          simaksi: {
            required: true,
            url: "https://booking.example.id/simaksi-resmi",
            provider: "Balai TN",
            feeWeekday: 20000,
            feeWeekend: 30000,
            quotaInfo: "100/hari",
            requirements: ["KTP"],
            notes: null,
            verifiedAt: "2026-01-10T00:00:00Z",
          },
        },
      ],
    };

    const basePayload = itineraryService.build(contextWithSimaksi);
    const staleV11Payload = {
      ...basePayload,
      briefing: {
        ...basePayload.briefing,
        grounded: Array.from(
          { length: 31 },
          (_, idx) => `Fasilitas Warung Uji #${idx + 1}: Rp 20.000.`,
        ),
      },
    };

    const findRecentSpy = vi
      .spyOn(aiRepository, "findRecent")
      .mockImplementation(async (_userId, hash) =>
        hash === legacyV11Hash
          ? ({
              id: "cache-v11",
              requestHash: legacyV11Hash,
              resultJson: staleV11Payload,
              createdAt: new Date(),
            } as never)
          : undefined,
      );
    const countSinceSpy = vi
      .spyOn(aiRepository, "countSince")
      .mockResolvedValue(0);
    const saveSpy = vi
      .spyOn(aiRepository, "save")
      .mockResolvedValue({} as never);
    const retrievalSpy = vi
      .spyOn(aiRetrieval, "build")
      .mockResolvedValue(contextWithSimaksi);
    const geminiSpy = vi.spyOn(geminiService, "generate").mockResolvedValue(null);
    const settingsSpy = vi
      .spyOn(settingsService, "getGeminiConfig")
      .mockResolvedValue({
        apiKey: null,
        model: AppConfig.load().aiModel,
      });
    const bmkgSpy = vi.spyOn(bmkgService, "getAlertsFeed").mockResolvedValue({
      fetchedAt: "2026-07-04T00:00:00Z",
      items: [],
    });

    try {
      const generated = await aiService.generate(
        "11111111-1111-4111-a111-111111111111",
        input,
      );

      expect(findRecentSpy).toHaveBeenCalledWith(
        "11111111-1111-4111-a111-111111111111",
        expectedV12Hash,
        expect.any(Date),
      );
      expect(findRecentSpy.mock.calls[0]?.[1]).not.toBe(legacyV11Hash);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(generated.briefing.grounded.length).toBeLessThanOrEqual(30);
      expect(
        generated.briefing.grounded.some((l) =>
          l.includes("https://booking.example.id/simaksi-resmi"),
        ),
      ).toBe(true);

      const parsed = createPlanSchema.safeParse({
        title: generated.itinerary.title,
        startDate: "2026-07-04",
        endDate: "2026-07-04",
        peopleCount: 2,
        totalBudget: 250000,
        originProvince: "Jawa Timur",
        note: "",
        summary: generated.itinerary.summary,
        engine: generated.engine,
        destinationIds: [destinationId],
        briefing: generated.briefing,
        days: generated.itinerary.days,
        sources: generated.sources,
        checklist: generated.checklistItems,
        checklistReady: false,
      });
      expect(parsed.success).toBe(true);
    } finally {
      findRecentSpy.mockRestore();
      countSinceSpy.mockRestore();
      saveSpy.mockRestore();
      retrievalSpy.mockRestore();
      geminiSpy.mockRestore();
      settingsSpy.mockRestore();
      bmkgSpy.mockRestore();
    }
  });

  it("menormalisasi cache hit briefing.{grounded,general,warnings} meski BMKG kosong atau gagal", async () => {
    const { aiRepository } = await import(
      "../../src/repositories/AiRepository"
    );

    const input = {
      destinationIds: [destinationId],
      durationDays: 1,
      startDate: "2026-07-04",
      peopleCount: 1,
      budgetPerPerson: 200000,
    };

    const basePayload = itineraryService.build(context);
    const portalLine =
      "Portal resmi SIMAKSI Gunung Uji: https://booking.example.id/gunung-uji";
    const facilityLines = Array.from(
      { length: 30 },
      (_, idx) => `Warung Uji (makanan) #${idx + 1}: Rp 20.000.`,
    );
    const bloatedCachedPayload = {
      ...basePayload,
      sources: [
        { type: "destination" as const, id: destinationId, label: "Gunung Uji" },
        { type: "support" as const, id: supportId, label: "Warung Uji" },
      ],
      briefing: {
        grounded: [...facilityLines, portalLine],
        general: Array.from(
          { length: 31 },
          (_, idx) => `Catatan umum #${idx + 1}: ${"g".repeat(620)}`,
        ),
        warnings: Array.from(
          { length: 31 },
          (_, idx) => `Peringatan cache #${idx + 1}: ${"w".repeat(620)}`,
        ),
      },
      recommendations: [
        {
          destinationId,
          name: "Gunung Uji",
          slug: "gunung-uji",
          province: "Jawa Timur",
          difficulty: "menengah" as const,
          reason: "Cocok",
        },
      ],
    };

    const findRecentSpy = vi
      .spyOn(aiRepository, "findRecent")
      .mockResolvedValue({
        id: "cache-bloated",
        requestHash: "any",
        resultJson: bloatedCachedPayload,
        createdAt: new Date(),
      } as never);
    const countSinceSpy = vi
      .spyOn(aiRepository, "countSince")
      .mockResolvedValue(0);
    const { destinationService } = await import(
      "../../src/services/DestinationService"
    );
    const geoSpy = vi
      .spyOn(destinationService, "findPublishedGeoTargetsByIds")
      .mockResolvedValue([
        {
          id: destinationId,
          name: "Gunung Uji",
          province: "Jawa Timur",
          district: "Kabupaten Uji",
          latitude: -7.9,
          longitude: 112.9,
        },
      ]);
    const bmkgSpy = vi
      .spyOn(bmkgService, "getAlertsFeed")
      .mockResolvedValueOnce({
        fetchedAt: "2026-07-04T00:00:00Z",
        items: [],
      })
      .mockRejectedValueOnce(new Error("BMKG offline"));

    try {
      for (const runIdx of [0, 1]) {
        const res = await aiService.generate(
          "11111111-1111-4111-a111-111111111111",
          input,
        );
        expect(res.briefing.grounded.length).toBeLessThanOrEqual(30);
        expect(res.briefing.general.length).toBeLessThanOrEqual(30);
        expect(res.briefing.warnings.length).toBeLessThanOrEqual(30);
        expect(res.briefing.grounded).toContain(portalLine);
        for (const line of [
          ...res.briefing.grounded,
          ...res.briefing.general,
          ...res.briefing.warnings,
        ]) {
          expect(line.length).toBeLessThanOrEqual(600);
        }

        const parsed = createPlanSchema.safeParse({
          title: res.itinerary.title,
          startDate: "2026-07-04",
          endDate: "2026-07-04",
          peopleCount: 1,
          totalBudget: 200000,
          originProvince: "Jawa Timur",
          note: "",
          summary: res.itinerary.summary,
          engine: res.engine,
          destinationIds: [destinationId],
          briefing: res.briefing,
          days: res.itinerary.days,
          sources: res.sources,
          checklist: res.checklistItems,
          checklistReady: false,
        });
        expect(parsed.success, `run ${runIdx}`).toBe(true);
      }
    } finally {
      findRecentSpy.mockRestore();
      countSinceSpy.mockRestore();
      geoSpy.mockRestore();
      bmkgSpy.mockRestore();
    }
  });

  it("memotong ringkasan destinasi berawalan label portal >700 karakter ke <=600 dan menjaga URL SIMAKSI 500-char di Tier 0", () => {
    const longSeasons = Array.from(
      { length: 6 },
      (_, idx) => `Musim Kemarau Panjang Wilayah Pegunungan Sektor ${idx + 1} (${"s".repeat(95)})`,
    );
    const genuineUrl500 = `https://booking.example.id/${"p".repeat(500 - "https://booking.example.id/".length)}`;
    expect(genuineUrl500.length).toBe(500);

    const adversarialDestinations = [
      {
        id: "11111111-1111-4111-a111-111111111201",
        name: "Portal resmi SIMAKSI Gunung Panjang",
        slug: "portal-resmi-simaksi-gunung-panjang",
        tagline: "Puncak uji",
        images: ["https://example.test/gunung.jpg"],
        province: "Jawa Timur",
        regency: "Kabupaten Uji",
        difficulty: "menengah" as const,
        elevationMeters: 2500,
        bestSeason: longSeasons,
        guideRequired: false,
        description: "Destinasi dengan nama menyerupai label portal.",
        categories: ["Gunung"],
      },
      {
        id: "11111111-1111-4111-a111-111111111202",
        name: "Tautan SIMAKSI (belum diverifikasi) Bukit Panjang",
        slug: "tautan-simaksi-bukit-panjang",
        tagline: "Bukit uji",
        images: ["https://example.test/bukit.jpg"],
        province: "Jawa Tengah",
        regency: "Kabupaten Uji 2",
        difficulty: "ramah-pemula" as const,
        elevationMeters: 1600,
        bestSeason: longSeasons,
        guideRequired: false,
        description: "Destinasi kedua dengan nama menyerupai label tautan.",
        categories: ["Bukit"],
      },
      ...Array.from({ length: 5 }, (_, idx) => ({
        id: `11111111-1111-4111-a111-11111111120${idx + 3}`,
        name: `Gunung Asli ${idx + 1}`,
        slug: `gunung-asli-${idx + 1}`,
        tagline: `Puncak ${idx + 1}`,
        images: ["https://example.test/gunung.jpg"],
        province: "Jawa Barat",
        regency: `Kabupaten ${idx + 3}`,
        difficulty: "menengah" as const,
        elevationMeters: 2200 + idx * 100,
        bestSeason: ["Juli"],
        guideRequired: false,
        description: `Destinasi ${idx + 1}.`,
        categories: ["Gunung"],
        simaksi: {
          required: true,
          url: idx === 0 ? genuineUrl500 : `https://simaksi.example.id/gunung-${idx + 1}`,
          provider: `Balai TN ${idx + 1}`,
          feeWeekday: 25000,
          feeWeekend: 35000,
          quotaInfo: "100/hari",
          requirements: ["KTP"],
          notes: null,
          verifiedAt: idx === 0 ? "2026-01-10T00:00:00Z" : null,
        },
      })),
    ];

    const adversarialRoutes = adversarialDestinations.map((dest, idx) => ({
      id: `22222222-2222-4222-a222-22222222220${idx + 1}`,
      destinationId: dest.id,
      name: `Jalur ${idx + 1}`,
      status: "open" as const,
      totalDistanceKm: 7 + idx,
      totalGainMeters: 800,
      estimatedDurationMinutes: 240,
    }));

    const adversarialSupports = adversarialDestinations.flatMap((dest, dIdx) =>
      (["penginapan", "makanan", "transportasi"] as const).map(
        (category, sIdx) => ({
          id: `33333333-3333-4333-a333-33333333${String(dIdx * 3 + sIdx + 1).padStart(4, "0")}`,
          destinationId: dest.id,
          category,
          name: `Fasilitas ${dIdx + 1}-${sIdx + 1}`,
          priceLabel: "Rp 40.000",
          priceMin: 40000,
          priceMax: 80000,
          unit: "paket",
        }),
      ),
    );

    const adversarialContext: AiContext = {
      ...context,
      preference: {
        days: 7,
        startDate: "2026-07-04",
        peopleCount: 2,
        budgetPerPerson: 300000,
        destinationIds: adversarialDestinations.map((d) => d.id),
      },
      destinations: adversarialDestinations,
      routes: adversarialRoutes,
      supports: adversarialSupports,
      relaxed: [],
      queryMatched: true,
      unmatchedTerms: [],
      invalidDestinationIds: [],
    };

    const validated = aiPayloadValidator.validate(
      {
        itinerary: {
          title: "Rencana Uji Prefiks Portal",
          summary: "Ringkasan uji.",
          days: adversarialDestinations.map((dest, idx) => ({
            day: idx + 1,
            title: `Hari ${idx + 1}`,
            items: [
              {
                destinationId: dest.id,
                destinationName: dest.name,
                routeId: adversarialRoutes[idx]!.id,
                supportIds: adversarialSupports
                  .filter((s) => s.destinationId === dest.id)
                  .map((s) => s.id),
                activity: "Pendakian",
              },
            ],
          })),
        },
        briefing: { grounded: [], general: [], warnings: [] },
        checklist: ["KTP"],
      },
      adversarialContext,
      "gemini",
      "gemini-3.5-flash-lite",
    );
    expect(validated).not.toBeNull();

    const finalPayload = itineraryService.applyPostReasoningChecks(
      validated!,
      adversarialContext,
      adversarialContext.preference,
    );

    expect(finalPayload.briefing.grounded.length).toBeLessThanOrEqual(30);
    for (const line of finalPayload.briefing.grounded) {
      expect(line.length).toBeLessThanOrEqual(600);
    }

    const portalSpoofSummary = finalPayload.briefing.grounded.find((l) =>
      l.startsWith("Portal resmi SIMAKSI Gunung Panjang ("),
    );
    const tautanSpoofSummary = finalPayload.briefing.grounded.find((l) =>
      l.startsWith("Tautan SIMAKSI (belum diverifikasi) Bukit Panjang ("),
    );
    expect(portalSpoofSummary).toBeDefined();
    expect(portalSpoofSummary!.length).toBeLessThanOrEqual(600);
    expect(tautanSpoofSummary).toBeDefined();
    expect(tautanSpoofSummary!.length).toBeLessThanOrEqual(600);

    expect(
      finalPayload.briefing.grounded.some((l) => l.includes(genuineUrl500)),
    ).toBe(true);
    for (const dest of adversarialDestinations) {
      if (dest.simaksi?.url) {
        expect(
          finalPayload.briefing.grounded.some((l) =>
            l.includes(dest.simaksi!.url!),
          ),
        ).toBe(true);
      }
    }

    const parsed = createPlanSchema.safeParse({
      title: finalPayload.itinerary.title,
      startDate: "2026-07-04",
      endDate: "2026-07-10",
      peopleCount: 2,
      totalBudget: 300000,
      originProvince: "Jawa Timur",
      note: "",
      summary: finalPayload.itinerary.summary,
      engine: "gemini",
      destinationIds: adversarialDestinations.map((d) => d.id),
      briefing: finalPayload.briefing,
      days: finalPayload.itinerary.days,
      sources: finalPayload.sources,
      checklist: finalPayload.checklistItems,
      checklistReady: false,
    });
    expect(parsed.success).toBe(true);
  });

  it("menormalkan baris baru pada nama destinasi agar URL SIMAKSI 500-char tetap di Tier 0", () => {
    const url500 = `https://booking.example.id/${"m".repeat(500 - "https://booking.example.id/".length)}`;
    expect(url500.length).toBe(500);

    const lines = buildSimaksiGroundedLines(
      "Gunung Semeru\nJalur Ranu Pane\r\nTNBTS",
      {
        required: true,
        url: url500,
        provider: "BBTNBTS",
        feeWeekday: 19000,
        feeWeekend: 24000,
        quotaInfo: "600/hari",
        requirements: ["KTP"],
        notes: null,
        verifiedAt: "2026-01-10T00:00:00Z",
      },
    );

    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(line).not.toMatch(/[\r\n]/);
      expect(line.length).toBeLessThanOrEqual(600);
    }
    expect(lines[1]).toContain(url500);

    const tier0Only = capGroundedLines(lines, { maxLines: 1 });
    expect(tier0Only).toHaveLength(1);
    expect(tier0Only[0]).toContain(url500);
    expect(tier0Only[0]).toMatch(/^Portal resmi SIMAKSI /);

    const summaryLine = "Izin/SIMAKSI Gunung Uji: wajib SIMAKSI.";
    const rawMultilineUrl = `Portal resmi SIMAKSI Gunung\nPuncak: ${url500}`;
    const directTier0 = capGroundedLines([summaryLine, rawMultilineUrl], {
      maxLines: 1,
    });
    expect(directTier0).toHaveLength(1);
    expect(directTier0[0]).toBe(
      `Portal resmi SIMAKSI Gunung Puncak: ${url500}`,
    );
  });
});
