import { createHash } from "node:crypto";
import { AppConfig } from "../../config/AppConfig";
import { aiRepository } from "../../repositories/AiRepository";
import type {
  AiChecklistItem,
  AiContext,
  AiItineraryPayload,
  AiOptions,
  AiPreferenceInput,
} from "../../types/ai";
import { AppError } from "../../utils/errors";
import type { DestinationGeoTarget } from "../../types/weather";
import { bmkgService } from "../BmkgService";
import { destinationService } from "../DestinationService";
import { geminiService } from "./GeminiService";
import { itineraryService } from "./ItineraryService";
import { aiRetrieval } from "./RetrievalService";
import {
  MAX_BRIEFING_LINES,
  capBriefingLines,
  capGroundedLines,
} from "./SimaksiChecklistHelper";

class AiService {
  private normalizeProvinceName(value?: string | null): string {
    return (value ?? "")
      .trim()
      .toLowerCase()
      .replace(/^provinsi\s+/, "")
      .replace(/^dki\s+/, "jakarta ")
      .replace(/^di\s+/, "yogyakarta ")
      .trim();
  }

  private needsInterprovinceTransport(
    context: AiContext,
    input: AiPreferenceInput,
  ): boolean {
    const origin = this.normalizeProvinceName(input.originProvince);
    if (!origin) return false;
    return context.destinations.some((destination) => {
      const province = this.normalizeProvinceName(destination.province);
      return province.length > 0 && province !== origin;
    });
  }

  private mergeChecklistItems(
    primary: AiChecklistItem[],
    fallback: AiChecklistItem[],
  ): AiChecklistItem[] {
    const seen = new Set<string>();
    const merged: AiChecklistItem[] = [];
    for (const item of [...primary, ...fallback]) {
      const key = item.name.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }

  private hashInput(input: AiPreferenceInput): string {
    return createHash("sha256")
      // Bump when the prompt/retrieval contract changes so older cached rows do
      // not bypass new grounding/notice rules.
      .update("ai-v12:")
      .update(JSON.stringify(input, Object.keys(input).sort()))
      .digest("hex");
  }

  private normalizeBriefing(result: AiItineraryPayload): AiItineraryPayload {
    const supportLinePrefixes = (result.sources ?? [])
      .filter((s) => s.type === "support")
      .map((s) => `${s.label} (`);
    return {
      ...result,
      briefing: {
        ...result.briefing,
        grounded: capGroundedLines(result.briefing?.grounded ?? [], {
          maxLines: MAX_BRIEFING_LINES,
          supportLinePrefixes,
        }),
        general: capBriefingLines(
          result.briefing?.general ?? [],
          MAX_BRIEFING_LINES,
        ),
        warnings: capBriefingLines(
          result.briefing?.warnings ?? [],
          MAX_BRIEFING_LINES,
        ),
      },
    };
  }

  /** Add a consistent "not found in catalog" notice to any engine result. */
  attachQueryNotice(
    result: AiItineraryPayload,
    context: AiContext,
  ): AiItineraryPayload {
    const warnings = [...result.briefing.warnings];
    let notice = result.notice;

    if (context.invalidDestinationIds.length > 0) {
      warnings.unshift(
        `${context.invalidDestinationIds.length} destinasi pilihan tidak ditemukan di katalog dan dilewati.`,
      );
    }

    if (!context.queryMatched) {
      const terms = context.unmatchedTerms.join(", ");
      const label = terms ? ` (${terms})` : "";
      const hasAlternatives = context.destinations.length > 0;
      notice = hasAlternatives
        ? `Maaf, destinasi yang kamu cari${label} belum ada di Dolenae. Berikut rekomendasi alternatif yang paling sesuai dengan preferensimu.`
        : `Maaf, destinasi yang kamu cari${label} belum ada di Dolenae dan belum ada alternatif yang cocok. Coba longgarkan preferensimu.`;
      warnings.unshift(
        hasAlternatives
          ? `Kata kunci "${terms}" belum ada di data destinasi; itinerary memakai alternatif terdekat.`
          : `Kata kunci "${terms}" belum ada di data destinasi dan tidak ada alternatif yang cocok.`,
      );
    }

    return {
      ...result,
      notice,
      briefing: {
        ...result.briefing,
        warnings: capBriefingLines(warnings),
      },
    };
  }

  /**
   * Append live BMKG weather/earthquake warnings for matched destinations
   * without mutating the stored AI cache row or failing if BMKG is offline.
   */
  async attachLiveBmkgWarnings(
    result: AiItineraryPayload,
    context?: AiContext,
  ): Promise<AiItineraryPayload> {
    const normalized = this.normalizeBriefing(result);
    const BMKG_ENRICH_TIMEOUT_MS = 2000;
    const deadlineController = new AbortController();
    const timer = setTimeout(
      () => deadlineController.abort(),
      BMKG_ENRICH_TIMEOUT_MS,
    );

    try {
      let targets: DestinationGeoTarget[] = [];
      if (context?.destinations.length) {
        targets = context.destinations.map((d) => ({
          id: d.id,
          name: d.name,
          province: d.province ?? "",
          district: d.regency ?? "",
          latitude: d.latitude ?? null,
          longitude: d.longitude ?? null,
        }));
      } else if ((result.recommendations?.length ?? 0) > 0) {
        const recIds = [
          ...new Set(
            (result.recommendations ?? []).map((r) => r.destinationId),
          ),
        ];
        targets = await Promise.race([
          destinationService.findPublishedGeoTargetsByIds(recIds),
          new Promise<DestinationGeoTarget[]>((resolve) => {
            deadlineController.signal.addEventListener(
              "abort",
              () => resolve([]),
              { once: true },
            );
          }),
        ]);
      }

      if (targets.length === 0 || deadlineController.signal.aborted) {
        return normalized;
      }

      const feed = await Promise.race([
        bmkgService.getAlertsFeed(targets, {
          signal: deadlineController.signal,
        }),
        new Promise<null>((resolve) => {
          if (deadlineController.signal.aborted) {
            resolve(null);
            return;
          }
          deadlineController.signal.addEventListener(
            "abort",
            () => resolve(null),
            { once: true },
          );
        }),
      ]);
      if (!feed || feed.items.length === 0) return normalized;

      const liveLines = feed.items.map((item) =>
        item.body.endsWith("Sumber: BMKG")
          ? `${item.title}: ${item.body}`
          : `${item.title}: ${item.body} Sumber: BMKG`,
      );
      const boundedLive = capBriefingLines(liveLines, MAX_BRIEFING_LINES);
      const liveSet = new Set(boundedLive);
      const existingWithoutLive = normalized.briefing.warnings.filter(
        (w) => !liveSet.has(w),
      );
      const existingBudget = Math.max(
        0,
        MAX_BRIEFING_LINES - boundedLive.length,
      );
      return {
        ...normalized,
        briefing: {
          ...normalized.briefing,
          warnings: [
            ...existingWithoutLive.slice(0, existingBudget),
            ...boundedLive,
          ],
        },
      };
    } catch {
      return normalized;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Preference options derived from destinations currently in the catalog. */
  async getOptions(): Promise<AiOptions> {
    const list = await destinationService.list({
      page: 1,
      limit: 100,
      sort: "name",
      order: "asc",
      status: "published",
    });

    const regions = new Set<string>();
    const activities = new Set<string>();
    const terrains = new Set<string>();

    for (const destination of list.items) {
      if (destination.location.province) {
        regions.add(destination.location.province);
      }
      for (const activity of destination.activities) activities.add(activity);
      for (const terrain of destination.terrain) terrains.add(terrain);
    }

    const sorted = (values: Set<string>) =>
      [...values].sort((a, b) => a.localeCompare(b));

    return {
      regions: sorted(regions),
      activities: sorted(activities),
      terrains: sorted(terrains),
      difficulties: [
        { label: "Ramah pemula", value: "ramah-pemula" },
        { label: "Menengah", value: "menengah" },
        { label: "Sulit", value: "sulit" },
      ],
      durations: [1, 2, 3, 4, 5, 6, 7],
    };
  }

  async generate(
    userId: string,
    input: AiPreferenceInput,
    options: { refresh?: boolean } = {},
  ): Promise<AiItineraryPayload> {
    const config = AppConfig.load();
    const cacheSince = new Date(
      Date.now() - config.aiCacheTtlHours * 60 * 60 * 1000,
    );
    const requestHash = this.hashInput(input);

    if (!options.refresh) {
      const cached = await aiRepository.findRecent(
        userId,
        requestHash,
        cacheSince,
      );
      if (cached) {
        return this.attachLiveBmkgWarnings(
          cached.resultJson as AiItineraryPayload,
        );
      }
    }

    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const usage = await aiRepository.countSince(userId, dayStart);
    if (usage >= config.aiDailyLimit) {
      throw new AppError(
        429,
        "AI_RATE_LIMITED",
        `Batas harian AI tercapai (${config.aiDailyLimit}/hari). Coba lagi besok.`,
      );
    }

    const startedAt = Date.now();
    const context = await aiRetrieval.build(input);
    const effectivePreference = context.preference;

    // Gemini is optional. Skip it entirely when retrieval found no destination,
    // otherwise the model tends to invent generic ungrounded stops.
    let result =
      context.destinations.length > 0
        ? await geminiService.generate(context, effectivePreference)
        : null;
    if (!result) {
      result = itineraryService.build(context, effectivePreference);
    }
    result = this.attachQueryNotice(result, context);

    // Keep the AI checklist useful even when the model returns only a few
    // items. The deterministic list fills the gaps without touching the
    // model's itinerary.
    const originDiff = this.needsInterprovinceTransport(
      context,
      effectivePreference,
    );
    const hasInterprovinceAlternatives = result.checklistItems.some(
      (item) =>
        item.alternativeGroup === "transport-antarprovinsi" ||
        /pesawat|kapal laut/i.test(item.name),
    );
    if (
      context.destinations.length > 0 &&
      (result.checklistItems.length < 12 ||
        (originDiff && !hasInterprovinceAlternatives))
    ) {
      const requestedDays = Math.min(
        Math.max(effectivePreference.durationDays ?? 2, 1),
        7,
      );
      const scheduledIds = new Set(
        result.itinerary.days
          .flatMap((day) => day.items.map((item) => item.destinationId))
          .filter((id): id is string => Boolean(id)),
      );
      const scheduledDestinations =
        scheduledIds.size > 0
          ? context.destinations.filter((dest) => scheduledIds.has(dest.id))
          : context.destinations;
      const fallback = itineraryService.buildChecklist(
        context,
        effectivePreference,
        scheduledDestinations,
        requestedDays,
      );
      const additions =
        result.checklistItems.length < 12
          ? fallback
          : fallback.filter(
              (item) =>
                item.alternativeGroup === "transport-antarprovinsi",
            );
      const checklistItems = this.mergeChecklistItems(
        result.checklistItems,
        additions,
      );
      result = {
        ...result,
        checklistItems,
        checklist: checklistItems.map((item) => item.name),
      };
    }

    result = itineraryService.applyPostReasoningChecks(
      result,
      context,
      effectivePreference,
    );

    result = {
      ...result,
      recommendations: itineraryService.buildRecommendations(context, result),
    };

    const latencyMs = Date.now() - startedAt;

    await aiRepository
      .save({
        userId,
        requestHash,
        request: input,
        result,
        model: result.model ?? config.aiModel,
        engine: result.engine,
        latencyMs,
        status: result.engine === "gemini" ? "ok" : "fallback",
      })
      .catch(() => undefined);

    return this.attachLiveBmkgWarnings(result, context);
  }
}

export const aiService = new AiService();
