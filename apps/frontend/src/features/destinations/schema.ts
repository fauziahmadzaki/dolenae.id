import { z } from "zod";
import { isSafePublicHttpsUrl } from "~/lib/url";
import type {
  CategoryType,
  DestinationSimaksi,
  DestinationStatus,
  Difficulty,
  SimaksiExtractionDraft,
} from "~/types/domain";

export const difficultyLabels: Record<Difficulty, string> = {
  "ramah-pemula": "Ramah pemula",
  menengah: "Menengah",
  sulit: "Sulit",
};

export const statusLabels: Record<DestinationStatus, string> = {
  draft: "Draf",
  published: "Published",
  archived: "Diarsipkan",
};

export const categoryTypeLabels: Record<CategoryType, string> = {
  terrain: "Terrain",
  activity: "Aktivitas",
};

/** Lucide icons offered in the category dialog (design §1). */
export const categoryIconOptions = [
  { value: "lucide:mountain", label: "Gunung" },
  { value: "lucide:trees", label: "Hutan" },
  { value: "lucide:waves", label: "Danau / pantai" },
  { value: "lucide:tent", label: "Camping" },
  { value: "lucide:footprints", label: "Hiking" },
  { value: "lucide:map-pin", label: "Lokasi" },
  { value: "lucide:sun", label: "Sunrise" },
  { value: "lucide:leaf", label: "Alam" },
  { value: "lucide:camera", label: "Fotografi" },
  { value: "lucide:circle", label: "Lainnya" },
];

export const categoryFormSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(80),
  slug: z
    .string()
    .trim()
    .max(100)
    .refine(
      (value) => value === "" || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value),
      "Slug hanya huruf kecil, angka, dan tanda hubung",
    ),
  type: z.enum(["terrain", "activity"]),
  icon: z.string().trim().min(1, "Pilih ikon"),
  description: z.string().trim().max(1000),
});

export type CategoryForm = z.infer<typeof categoryFormSchema>;

const csvList = (max = 40) =>
  z
    .string()
    .max(2000)
    .refine(
      (value) => value.split(",").filter((item) => item.trim()).length <= max,
      `Maksimal ${max} item`,
    );

const numberField = (label: string, min: number, max: number, integer = false) =>
  z.string().refine((value) => {
    if (value.trim() === "") return true;
    const parsed = Number(value);
    return (
      Number.isFinite(parsed) &&
      parsed >= min &&
      parsed <= max &&
      (!integer || Number.isInteger(parsed))
    );
  }, `${label} harus angka ${min}–${max}`);

const parseRequirementLines = (value: string): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
};

const simaksiUrlField = z
  .string()
  .trim()
  .max(500, "Link portal maksimal 500 karakter")
  .refine(
    (value) => value === "" || isSafePublicHttpsUrl(value),
    "Gunakan tautan HTTPS publik yang valid (tanpa localhost/IP lokal)",
  );

const simaksiRequirementsField = z
  .string()
  .refine((value) => {
    const lines = parseRequirementLines(value);
    return lines.length <= 20 && lines.every((line) => line.length <= 200);
  }, "Maksimal 20 syarat dan masing-masing maksimal 200 karakter");

/** Form payload (everything as strings for easy controlled inputs). */
export const destinationFormSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(120),
  slug: z
    .string()
    .trim()
    .max(140)
    .refine(
      (value) => value === "" || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value),
      "Slug hanya huruf kecil, angka, dan tanda hubung",
    ),
  tagline: z.string().trim().max(200),
  description: z.string().trim().max(50000),
  difficulty: z.enum(["ramah-pemula", "menengah", "sulit"]),
  status: z.enum(["draft", "published", "archived"]),
  bestSeason: csvList(),
  tags: csvList(),
  categoryIds: z.array(z.string().uuid()),
  province: z.string().trim().max(80),
  regency: z.string().trim().max(80),
  district: z.string().trim().max(80),
  latitude: numberField("Latitude", -90, 90),
  longitude: numberField("Longitude", -180, 180),
  accessPoint: z.string().trim().max(160),
  accessDescription: z.string().trim().max(4000),
  accessTransport: csvList(),
  accessDuration: z.string().trim().max(80),
  accessDistanceKm: numberField("Jarak akses", 0, 100000),
  elevationMeters: numberField("Ketinggian", -500, 9000, true),
  images: z.array(z.string().trim().min(1).max(2000)).max(20),
  guideRequired: z.boolean(),
  simaksiRequired: z.boolean(),
  simaksiUrl: simaksiUrlField,
  simaksiProvider: z.string().trim().max(160, "Pengelola maksimal 160 karakter"),
  simaksiFeeWeekday: numberField("Tarif hari kerja", 0, 100_000_000, true),
  simaksiFeeWeekend: numberField("Tarif akhir pekan", 0, 100_000_000, true),
  simaksiQuotaInfo: z.string().trim().max(240, "Info kuota maksimal 240 karakter"),
  simaksiRequirements: simaksiRequirementsField,
  simaksiNotes: z.string().trim().max(2000, "Catatan maksimal 2000 karakter"),
  simaksiVerified: z.boolean(),
  simaksiVerifiedAt: z.string(),
});

export type DestinationForm = z.infer<typeof destinationFormSchema>;

export const emptyDestinationForm: DestinationForm = {
  name: "",
  slug: "",
  tagline: "",
  description: "",
  difficulty: "menengah",
  status: "draft",
  bestSeason: "",
  tags: "",
  categoryIds: [],
  province: "",
  regency: "",
  district: "",
  latitude: "",
  longitude: "",
  accessPoint: "",
  accessDescription: "",
  accessTransport: "",
  accessDuration: "",
  accessDistanceKm: "",
  elevationMeters: "",
  images: [],
  guideRequired: false,
  simaksiRequired: false,
  simaksiUrl: "",
  simaksiProvider: "",
  simaksiFeeWeekday: "",
  simaksiFeeWeekend: "",
  simaksiQuotaInfo: "",
  simaksiRequirements: "",
  simaksiNotes: "",
  simaksiVerified: false,
  simaksiVerifiedAt: "",
};

const splitList = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const toNumber = (value: string): number | null =>
  value.trim() === "" ? null : Number(value);

const toText = (value: string): string | null =>
  value.trim() === "" ? null : value.trim();

/** Map the form model to the API body accepted by POST/PATCH /api/destinations. */
export function toDestinationPayload(form: DestinationForm) {
  return {
    name: form.name,
    slug: form.slug.trim() || undefined,
    tagline: toText(form.tagline),
    description: toText(form.description),
    difficulty: form.difficulty,
    status: form.status,
    bestSeason: splitList(form.bestSeason),
    tags: splitList(form.tags),
    categoryIds: form.categoryIds,
    location: {
      province: toText(form.province),
      regency: toText(form.regency),
      district: toText(form.district),
      latitude: toNumber(form.latitude),
      longitude: toNumber(form.longitude),
      accessPoint: toText(form.accessPoint),
    },
    access: {
      description: toText(form.accessDescription),
      transport: splitList(form.accessTransport),
      duration: toText(form.accessDuration),
      distanceKm: toNumber(form.accessDistanceKm),
    },
    elevationMeters: toNumber(form.elevationMeters),
    images: form.images.map((image) => image.trim()).filter(Boolean),
    guideRequired: form.guideRequired,
    simaksi: {
      required: form.simaksiRequired,
      url: toText(form.simaksiUrl),
      provider: toText(form.simaksiProvider),
      feeWeekday: toNumber(form.simaksiFeeWeekday),
      feeWeekend: toNumber(form.simaksiFeeWeekend),
      quotaInfo: toText(form.simaksiQuotaInfo),
      requirements: parseRequirementLines(form.simaksiRequirements),
      notes: toText(form.simaksiNotes),
      verifiedAt: form.simaksiVerified
        ? form.simaksiVerifiedAt.trim() || new Date().toISOString()
        : null,
    },
  };
}

/** Hydrate the form model from a destination detail (edit flow). */
export function toDestinationForm(detail: {
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  difficulty: Difficulty;
  status: DestinationStatus;
  bestSeason: string[];
  tags: string[];
  categoryIds: string[];
  location: {
    province: string | null;
    regency: string | null;
    district: string | null;
    latitude: number | null;
    longitude: number | null;
    accessPoint: string | null;
  };
  access: {
    description: string | null;
    transport: string[];
    duration: string | null;
    distanceKm: number | null;
  };
  elevationMeters: number | null;
  images: string[];
  guideRequired: boolean;
  simaksi?: DestinationSimaksi | null;
}): DestinationForm {
  const join = (values: string[]) => values.join(", ");
  const text = (value: string | null) => value ?? "";
  const num = (value: number | null) => (value === null ? "" : String(value));
  const simaksi = detail.simaksi;

  return {
    name: detail.name,
    slug: detail.slug,
    tagline: text(detail.tagline),
    description: text(detail.description),
    difficulty: detail.difficulty,
    status: detail.status,
    bestSeason: join(detail.bestSeason),
    tags: join(detail.tags),
    categoryIds: detail.categoryIds,
    province: text(detail.location.province),
    regency: text(detail.location.regency),
    district: text(detail.location.district),
    latitude: num(detail.location.latitude),
    longitude: num(detail.location.longitude),
    accessPoint: text(detail.location.accessPoint),
    accessDescription: text(detail.access.description),
    accessTransport: join(detail.access.transport),
    accessDuration: text(detail.access.duration),
    accessDistanceKm: num(detail.access.distanceKm),
    elevationMeters: num(detail.elevationMeters),
    images: detail.images,
    guideRequired: detail.guideRequired,
    simaksiRequired: simaksi?.required ?? false,
    simaksiUrl: text(simaksi?.url ?? null),
    simaksiProvider: text(simaksi?.provider ?? null),
    simaksiFeeWeekday: num(simaksi?.feeWeekday ?? null),
    simaksiFeeWeekend: num(simaksi?.feeWeekend ?? null),
    simaksiQuotaInfo: text(simaksi?.quotaInfo ?? null),
    simaksiRequirements: (simaksi?.requirements ?? []).join("\n"),
    simaksiNotes: text(simaksi?.notes ?? null),
    simaksiVerified: Boolean(simaksi?.verifiedAt),
    simaksiVerifiedAt: text(simaksi?.verifiedAt ?? null),
  };
}

/**
 * Apply Gemini extraction draft onto the destination form.
 * Always resets verification flags so the admin consciously verifies before saving.
 */
export function applySimaksiDraftToForm(
  prev: DestinationForm,
  draft: SimaksiExtractionDraft,
): DestinationForm {
  return {
    ...prev,
    simaksiRequired: draft.required,
    simaksiUrl: draft.url ?? "",
    simaksiProvider: draft.provider ?? "",
    simaksiFeeWeekday:
      draft.feeWeekday == null ? "" : String(draft.feeWeekday),
    simaksiFeeWeekend:
      draft.feeWeekend == null ? "" : String(draft.feeWeekend),
    simaksiQuotaInfo: draft.quotaInfo ?? "",
    simaksiRequirements: draft.requirements.join("\n"),
    simaksiNotes: draft.notes ?? "",
    simaksiVerified: false,
    simaksiVerifiedAt: "",
  };
}

export function resolveFirstInvalidStepField<StepKey extends string>(
  fieldErrors: Partial<Record<keyof DestinationForm, string>>,
  steps: readonly { key: StepKey }[],
  stepFields: Record<StepKey, readonly (keyof DestinationForm)[]>,
  preferredStep?: number,
): {
  targetStep: number;
  firstKey: keyof DestinationForm;
  firstMessage: string;
} | null {
  const stepHasError = (index: number): boolean => {
    const entry = steps[index];
    if (!entry) return false;
    return stepFields[entry.key].some((field) => Boolean(fieldErrors[field]));
  };

  let targetStep = -1;
  if (
    preferredStep !== undefined &&
    preferredStep >= 0 &&
    preferredStep < steps.length &&
    stepHasError(preferredStep)
  ) {
    targetStep = preferredStep;
  } else {
    targetStep = steps.findIndex((_, index) => stepHasError(index));
  }

  if (targetStep < 0) return null;

  const targetKey = steps[targetStep]!.key;
  const firstKey = stepFields[targetKey].find((field) =>
    Boolean(fieldErrors[field]),
  );
  if (!firstKey) return null;

  return {
    targetStep,
    firstKey,
    firstMessage: fieldErrors[firstKey]!,
  };
}

export const difficultyOptions = Object.entries(difficultyLabels).map(
  ([value, label]) => ({ value, label }),
);

export const statusOptions = Object.entries(statusLabels).map(
  ([value, label]) => ({ value, label }),
);
