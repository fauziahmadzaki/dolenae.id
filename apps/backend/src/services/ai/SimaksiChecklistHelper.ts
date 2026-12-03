import type { AiChecklistItem, AiContextDestination } from "../../types/ai";
import type { DestinationSimaksi } from "../../types/destination";
import { isStrictPublicHttpsUrl } from "../../utils/url";

const MAX_CHECKLIST_NOTE_LENGTH = 300;
export const MAX_BRIEFING_LINES = 30;
export const MAX_BRIEFING_LINE_LENGTH = 600;

const SIMAKSI_URL_LINE_RE =
  /^(?:Portal resmi SIMAKSI|Tautan SIMAKSI \(belum diverifikasi\))(?: [^\r\n]*)?: (https:\/\/\S+)$/;
const SIMAKSI_SUMMARY_LINE_RE = /^Izin\/SIMAKSI\s/;
const ROUTE_GROUNDED_LINE_RE =
  /^Jalur\s|:\s*\d+(?:\.\d+)?\s*km,\s*\+\d+\s*m,\s*±\d+\s*menit\.$/;
const FACILITY_GROUNDED_LINE_RE = /^Fasilitas\s/;

function isRecognizedSimaksiUrlLine(line: string): boolean {
  const match = SIMAKSI_URL_LINE_RE.exec(line);
  return Boolean(match?.[1] && isStrictPublicHttpsUrl(match[1]));
}

function formatRupiah(value: number): string {
  return `Rp ${value.toLocaleString("id-ID")}`;
}

export function clampBriefingLine(
  text: string,
  maxLength = MAX_BRIEFING_LINE_LENGTH,
): string {
  const normalized = text.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export function capBriefingLines(
  lines: string[],
  maxLines = MAX_BRIEFING_LINES,
  maxLineLength = MAX_BRIEFING_LINE_LENGTH,
): string[] {
  if (maxLines <= 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const bounded = clampBriefingLine(trimmed, maxLineLength);
    if (seen.has(bounded)) continue;
    seen.add(bounded);
    result.push(bounded);
    if (result.length >= maxLines) break;
  }
  return result;
}

export function capGroundedLines(
  lines: string[],
  options?: { maxLines?: number; supportLinePrefixes?: string[] },
): string[] {
  const maxLines = options?.maxLines ?? MAX_BRIEFING_LINES;
  if (maxLines <= 0) return [];
  const supportPrefixes = options?.supportLinePrefixes ?? [];
  const buckets: [string[], string[], string[], string[], string[]] = [
    [],
    [],
    [],
    [],
    [],
  ];
  const seen = new Set<string>();

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const bounded = clampBriefingLine(trimmed, MAX_BRIEFING_LINE_LENGTH);
    let tier = 2;
    if (isRecognizedSimaksiUrlLine(bounded)) {
      tier = 0;
    } else if (SIMAKSI_SUMMARY_LINE_RE.test(bounded)) {
      tier = 1;
    } else if (
      FACILITY_GROUNDED_LINE_RE.test(bounded) ||
      supportPrefixes.some((prefix) => prefix && bounded.startsWith(prefix))
    ) {
      tier = 4;
    } else if (ROUTE_GROUNDED_LINE_RE.test(bounded)) {
      tier = 3;
    }

    if (seen.has(bounded)) continue;
    seen.add(bounded);
    buckets[tier]!.push(bounded);
  }

  return buckets.flat().slice(0, maxLines);
}

export function buildSimaksiGroundedLines(
  destinationName: string,
  simaksi: DestinationSimaksi,
): string[] {
  const safeName = destinationName
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const lines: string[] = [];
  const summaryParts: string[] = [];
  if (simaksi.required) summaryParts.push("wajib SIMAKSI");
  if (simaksi.provider) summaryParts.push(`pengelola: ${simaksi.provider}`);
  if (simaksi.feeWeekday != null) {
    summaryParts.push(`tarif weekday ${formatRupiah(simaksi.feeWeekday)}`);
  }
  if (simaksi.feeWeekend != null) {
    summaryParts.push(`weekend ${formatRupiah(simaksi.feeWeekend)}`);
  }
  if (simaksi.quotaInfo) summaryParts.push(`kuota: ${simaksi.quotaInfo}`);

  if (summaryParts.length > 0) {
    lines.push(
      clampBriefingLine(
        `Izin/SIMAKSI ${safeName || "Destinasi"}: ${summaryParts.join(", ")}.`,
      ),
    );
  }

  if (simaksi.url) {
    const cleanUrl = simaksi.url.trim();
    const prefix = isSimaksiVerified(simaksi)
      ? "Portal resmi SIMAKSI"
      : "Tautan SIMAKSI (belum diverifikasi)";
    const fullLine = safeName
      ? `${prefix} ${safeName}: ${cleanUrl}`
      : `${prefix}: ${cleanUrl}`;
    if (fullLine.length <= MAX_BRIEFING_LINE_LENGTH) {
      lines.push(fullLine);
    } else {
      const fixedOverhead = `${prefix} : ${cleanUrl}`.length;
      const availableName = MAX_BRIEFING_LINE_LENGTH - fixedOverhead - 1;
      const trimmedName =
        availableName > 0
          ? `${safeName.slice(0, availableName).trimEnd()}…`
          : "";
      const candidate = trimmedName
        ? `${prefix} ${trimmedName}: ${cleanUrl}`
        : `${prefix}: ${cleanUrl}`;
      lines.push(
        candidate.length <= MAX_BRIEFING_LINE_LENGTH
          ? candidate
          : candidate.slice(0, MAX_BRIEFING_LINE_LENGTH),
      );
    }
  }

  return lines;
}

export function isSimaksiVerified(simaksi: DestinationSimaksi): boolean {
  return Boolean(
    simaksi.verifiedAt && !Number.isNaN(Date.parse(simaksi.verifiedAt)),
  );
}

export function buildBoundedNote(
  parts: string[],
  fallback: string,
  maxLength = MAX_CHECKLIST_NOTE_LENGTH,
): string {
  const cleaned = parts.map((p) => p.trim()).filter(Boolean);
  const joined = cleaned.length > 0 ? cleaned.join(" • ") : fallback;
  if (joined.length <= maxLength) return joined;
  return `${joined.slice(0, maxLength - 1).trimEnd()}…`;
}

export function resolveCatalogSimaksiFee(
  simaksi: DestinationSimaksi,
  startDate?: string,
): number | null {
  const { feeWeekday, feeWeekend } = simaksi;
  if (feeWeekday == null && feeWeekend == null) return null;

  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const parsed = new Date(`${startDate}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      const day = parsed.getUTCDay();
      const isWeekend = day === 0 || day === 6;
      return isWeekend
        ? (feeWeekend ?? feeWeekday ?? null)
        : (feeWeekday ?? feeWeekend ?? null);
    }
  }

  if (feeWeekday != null && feeWeekday > 0) return feeWeekday;
  if (feeWeekend != null && feeWeekend > 0) return feeWeekend;
  return feeWeekday ?? feeWeekend ?? null;
}

export function buildCatalogSimaksiChecklistItems(
  destinations: AiContextDestination[],
  startDate?: string,
): AiChecklistItem[] {
  const items: AiChecklistItem[] = [];

  for (const destination of destinations) {
    const simaksi = destination.simaksi;
    if (!simaksi) continue;

    const verified = isSimaksiVerified(simaksi);

    if (simaksi.feeWeekday != null || simaksi.feeWeekend != null) {
      const resolvedFee = resolveCatalogSimaksiFee(simaksi, startDate) ?? 0;
      const feeNoteParts: string[] = [];
      if (simaksi.feeWeekday != null) {
        feeNoteParts.push(`Weekday ${formatRupiah(simaksi.feeWeekday)}`);
      }
      if (simaksi.feeWeekend != null) {
        feeNoteParts.push(`Weekend ${formatRupiah(simaksi.feeWeekend)}`);
      }
      if (simaksi.provider) feeNoteParts.push(simaksi.provider);

      items.push({
        name: `Tiket / SIMAKSI ${destination.name}`,
        category: "biaya",
        estimatedCost: resolvedFee,
        note: buildBoundedNote(
          feeNoteParts,
          verified ? "Tarif resmi per orang" : "Tarif per orang",
        ),
        isRequired: simaksi.required,
      });
    }

    if (simaksi.required) {
      const adminNoteParts: string[] = [];
      if (simaksi.provider) adminNoteParts.push(`Pengelola: ${simaksi.provider}`);
      if (simaksi.quotaInfo) adminNoteParts.push(simaksi.quotaInfo);
      if (simaksi.url) {
        adminNoteParts.push(
          verified ? `Portal: ${simaksi.url}` : `Tautan: ${simaksi.url}`,
        );
      }
      if (simaksi.requirements.length > 0) {
        adminNoteParts.push(
          `Syarat: ${simaksi.requirements.slice(0, 3).join(", ")}`,
        );
      }

      items.push({
        name: `Daftar SIMAKSI ${destination.name}`,
        category: "administrasi",
        estimatedCost: null,
        note: buildBoundedNote(adminNoteParts, "Daftar sebelum keberangkatan"),
        isRequired: true,
      });
    }
  }

  return items;
}
