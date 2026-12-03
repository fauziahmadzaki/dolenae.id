import type {
  DestinationRow,
  DestinationStatus,
  Difficulty,
} from "../db/models";
import { categoryRepository } from "../repositories/CategoryRepository";
import { facilityRepository } from "../repositories/FacilityRepository";
import { destinationRepository } from "../repositories/DestinationRepository";
import type { PublicCategory } from "../types/category";
import type {
  CreateDestinationDto,
  DestinationAccess,
  DestinationFacilities,
  DestinationLocation,
  PublicDestination,
  PublicDestinationDetail,
  UpdateDestinationDto,
} from "../types/destination";
import { buildMeta, toPagination, type PaginationQuery } from "../utils/pagination";
import type { ApiMeta } from "../types/api";
import type { DestinationGeoTarget } from "../types/weather";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/errors";
import { slugify } from "../utils/slug";
import { categoryService } from "./CategoryService";

type CategoryLookup = Map<string, PublicCategory>;

/** Published facility types mapped to the amenity names the mobile frame shows. */
const AMENITY_BY_FACILITY_TYPE: Record<string, string> = {
  homestay: "Homestay dekat",
  ojek: "Ojek",
  parkir: "Parkir",
  warung: "Warung",
  toilet: "Toilet",
  mushola: "Mushola",
  jeep: "Jeep",
};

class DestinationService {
  async listPublishedGeoTargets(): Promise<DestinationGeoTarget[]> {
    const rows = await destinationRepository.listPublishedGeoTargets();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      province: row.province ?? "",
      district: row.district ?? "",
      latitude: this.toNumber(row.latitude),
      longitude: this.toNumber(row.longitude),
    }));
  }

  async findPublishedGeoTargetsByIds(
    ids: string[],
  ): Promise<DestinationGeoTarget[]> {
    const rows = await destinationRepository.findPublishedGeoTargetsByIds(ids);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      province: row.province ?? "",
      district: row.district ?? "",
      latitude: this.toNumber(row.latitude),
      longitude: this.toNumber(row.longitude),
    }));
  }

  private toNumber(value: string | null): number | null {
    return value === null ? null : Number(value);
  }

  private toNumeric(value: number | null | undefined): string | null {
    return value === null || value === undefined ? null : String(value);
  }

  private normalizeSimaksiRequirements(items?: string[]): string[] {
    if (!items || items.length === 0) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of items) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(trimmed);
    }
    return result;
  }

  private toDateOrNull(value: string | null | undefined): Date | null {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private toPublicDestination(
    row: DestinationRow,
    categoryIds: string[],
    categories: PublicCategory[],
    facilities?: DestinationFacilities,
  ): PublicDestination {
    // Classification is derived from the official category links, so a renamed
    // category is reflected everywhere without duplicated columns.
    const terrain = categories
      .filter((category) => category.type === "terrain")
      .map((category) => category.name)
      .sort((a, b) => a.localeCompare(b));
    const activities = categories
      .filter((category) => category.type === "activity")
      .map((category) => category.name)
      .sort((a, b) => a.localeCompare(b));

    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      tagline: row.tagline,
      description: row.description,
      difficulty: row.difficulty,
      bestSeason: row.bestSeason,
      tags: row.tags,
      terrain,
      activities,
      location: {
        province: row.province,
        regency: row.regency,
        district: row.district,
        latitude: this.toNumber(row.latitude),
        longitude: this.toNumber(row.longitude),
        accessPoint: row.accessPoint,
      },
      access: {
        description: row.accessDescription,
        transport: row.accessTransport,
        duration: row.accessDuration,
        distanceKm: this.toNumber(row.accessDistanceKm),
      },
      elevationMeters: row.elevationMeters,
      images: row.images,
      guideRequired: row.guideRequired,
      simaksi: {
        required: row.simaksiRequired ?? false,
        url: row.simaksiUrl ?? null,
        provider: row.simaksiProvider ?? null,
        feeWeekday: row.simaksiFeeWeekday ?? null,
        feeWeekend: row.simaksiFeeWeekend ?? null,
        quotaInfo: row.simaksiQuotaInfo ?? null,
        requirements: row.simaksiRequirements ?? [],
        notes: row.simaksiNotes ?? null,
        verifiedAt: row.simaksiVerifiedAt
          ? row.simaksiVerifiedAt.toISOString()
          : null,
      },
      status: row.status,
      verified: row.verified,
      categoryIds,
      ...(facilities !== undefined ? { facilities } : {}),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Validate category ids and build a lookup map for the response. */
  private async resolveCategories(
    categoryIds: string[],
  ): Promise<CategoryLookup> {
    const unique = [...new Set(categoryIds)];
    const rows = await categoryRepository.findByIds(unique);
    const found = new Set(rows.map((row) => row.id));
    const missing = unique.filter((id) => !found.has(id));
    if (missing.length > 0) {
      throw new BadRequestError("Kategori tidak ditemukan", { categoryIds: missing });
    }
    return new Map(rows.map((row) => [row.id, categoryService.toPublicCategory(row)]));
  }

  async getById(id: string): Promise<PublicDestinationDetail> {
    const row = await destinationRepository.findById(id);
    if (!row) throw new NotFoundError("Destinasi tidak ditemukan");
    const categoryIds = await destinationRepository.findCategoryIds(id);
    const lookup = await this.resolveCategories(categoryIds);
    const categories = categoryIds
      .map((categoryId) => lookup.get(categoryId))
      .filter((c): c is PublicCategory => Boolean(c));
    const facilities = await this.buildFacilities(id);
    return {
      ...this.toPublicDestination(row, categoryIds, categories),
      categories,
      facilities,
    };
  }

  /** Amenity counts from published facilities; unknown types are skipped. */
  private mapFacilityCounts(
    counts: { type: string; total: number }[],
  ): DestinationFacilities {
    const facilities: DestinationFacilities = {};
    for (const { type, total } of counts) {
      const amenity = AMENITY_BY_FACILITY_TYPE[type];
      if (amenity && total > 0) facilities[amenity] = total;
    }
    return facilities;
  }

  private async buildFacilities(
    destinationId: string,
  ): Promise<DestinationFacilities> {
    const counts = await facilityRepository.countPublishedTypes(destinationId);
    return this.mapFacilityCounts(counts);
  }

  /** Batch-hydrate DestinationRow entries with categories and published facility counts. */
  async hydratePublicDestinations(
    rows: DestinationRow[],
  ): Promise<PublicDestination[]> {
    if (rows.length === 0) return [];
    const destinationIds = rows.map((row) => row.id);
    // One pivot query and one facility-count query for the whole batch.
    const [links, facilityRows] = await Promise.all([
      destinationRepository.findCategoryLinks(destinationIds),
      facilityRepository.countPublishedTypesByDestinations(destinationIds),
    ]);
    const linked = new Map<string, string[]>();
    for (const link of links) {
      const list = linked.get(link.destinationId) ?? [];
      list.push(link.categoryId);
      linked.set(link.destinationId, list);
    }

    const facilityCountsByDestination = new Map<
      string,
      { type: string; total: number }[]
    >();
    for (const row of facilityRows) {
      const list = facilityCountsByDestination.get(row.destinationId) ?? [];
      list.push({ type: row.type, total: row.total });
      facilityCountsByDestination.set(row.destinationId, list);
    }

    // One lookup for every category referenced in this batch.
    const uniqueCategoryIds = [...new Set(links.map((link) => link.categoryId))];
    const categoryRows =
      uniqueCategoryIds.length > 0
        ? await categoryRepository.findByIds(uniqueCategoryIds)
        : [];
    const categoryById = new Map(
      categoryRows.map((row) => [row.id, categoryService.toPublicCategory(row)]),
    );

    return rows.map((row) => {
      const categoryIds = linked.get(row.id) ?? [];
      const categories = categoryIds
        .map((categoryId) => categoryById.get(categoryId))
        .filter((category): category is PublicCategory => Boolean(category));
      const facilities = this.mapFacilityCounts(
        facilityCountsByDestination.get(row.id) ?? [],
      );
      return this.toPublicDestination(row, categoryIds, categories, facilities);
    });
  }

  async list(
    query: PaginationQuery & {
      difficulty?: Difficulty;
      status?: DestinationStatus;
      categoryId?: string;
    },
  ): Promise<{ items: PublicDestination[]; meta: ApiMeta }> {
    const pagination = toPagination(query);
    const { items, total } = await destinationRepository.list({
      ...pagination,
      difficulty: query.difficulty,
      status: query.status,
      categoryId: query.categoryId,
    });
    return {
      items: await this.hydratePublicDestinations(items),
      meta: buildMeta(total, query.page, query.limit),
    };
  }

  async create(input: CreateDestinationDto): Promise<PublicDestinationDetail> {
    const slug = input.slug?.trim() || slugify(input.name);
    if (!slug) throw new BadRequestError("Slug destinasi tidak valid");
    if (await destinationRepository.slugExists(slug)) {
      throw new ConflictError("Slug destinasi sudah dipakai");
    }

    const categoryIds = [...new Set(input.categoryIds ?? [])];
    if (categoryIds.length > 0) await this.resolveCategories(categoryIds);

    const row = await destinationRepository.create({
      name: input.name,
      slug,
      tagline: input.tagline ?? null,
      description: input.description ?? null,
      difficulty: input.difficulty ?? "menengah",
      bestSeason: input.bestSeason ?? [],
      tags: input.tags ?? [],
      province: input.location?.province ?? null,
      regency: input.location?.regency ?? null,
      district: input.location?.district ?? null,
      latitude: this.toNumeric(input.location?.latitude),
      longitude: this.toNumeric(input.location?.longitude),
      accessPoint: input.location?.accessPoint ?? null,
      accessDescription: input.access?.description ?? null,
      accessTransport: input.access?.transport ?? [],
      accessDuration: input.access?.duration ?? null,
      accessDistanceKm: this.toNumeric(input.access?.distanceKm),
      elevationMeters: input.elevationMeters ?? null,
      images: input.images ?? [],
      guideRequired: input.guideRequired ?? false,
      simaksiRequired: input.simaksi?.required ?? false,
      simaksiUrl: input.simaksi?.url ?? null,
      simaksiProvider: input.simaksi?.provider ?? null,
      simaksiFeeWeekday: input.simaksi?.feeWeekday ?? null,
      simaksiFeeWeekend: input.simaksi?.feeWeekend ?? null,
      simaksiQuotaInfo: input.simaksi?.quotaInfo ?? null,
      simaksiRequirements: this.normalizeSimaksiRequirements(
        input.simaksi?.requirements,
      ),
      simaksiNotes: input.simaksi?.notes ?? null,
      simaksiVerifiedAt: this.toDateOrNull(input.simaksi?.verifiedAt),
      status: input.status ?? "draft",
    });

    if (categoryIds.length > 0) {
      await destinationRepository.replaceCategories(row.id, categoryIds);
    }

    return this.getById(row.id);
  }

  async update(
    id: string,
    input: UpdateDestinationDto,
  ): Promise<PublicDestinationDetail> {
    const existing = await destinationRepository.findById(id);
    if (!existing) throw new NotFoundError("Destinasi tidak ditemukan");

    const nextSlug =
      input.slug !== undefined && input.slug.trim() !== ""
        ? input.slug.trim()
        : undefined;

    if (nextSlug && nextSlug !== existing.slug) {
      if (await destinationRepository.slugExists(nextSlug, id)) {
        throw new ConflictError("Slug destinasi sudah dipakai");
      }
    }

    let categoryIds: string[] | undefined;
    if (input.categoryIds !== undefined) {
      categoryIds = [...new Set(input.categoryIds)];
      if (categoryIds.length > 0) await this.resolveCategories(categoryIds);
    }

    const patch: Parameters<typeof destinationRepository.update>[1] = {};
    if (input.name !== undefined) patch.name = input.name;
    if (nextSlug) patch.slug = nextSlug;
    if (input.tagline !== undefined) patch.tagline = input.tagline;
    if (input.description !== undefined) patch.description = input.description;
    if (input.difficulty !== undefined) patch.difficulty = input.difficulty;
    if (input.bestSeason !== undefined) patch.bestSeason = input.bestSeason;
    if (input.tags !== undefined) patch.tags = input.tags;
    if (input.location !== undefined) {
      if (input.location.province !== undefined) patch.province = input.location.province;
      if (input.location.regency !== undefined) patch.regency = input.location.regency;
      if (input.location.district !== undefined) patch.district = input.location.district;
      if (input.location.latitude !== undefined) {
        patch.latitude = this.toNumeric(input.location.latitude);
      }
      if (input.location.longitude !== undefined) {
        patch.longitude = this.toNumeric(input.location.longitude);
      }
      if (input.location.accessPoint !== undefined) {
        patch.accessPoint = input.location.accessPoint;
      }
    }
    if (input.access !== undefined) {
      if (input.access.description !== undefined) {
        patch.accessDescription = input.access.description;
      }
      if (input.access.transport !== undefined) {
        patch.accessTransport = input.access.transport;
      }
      if (input.access.duration !== undefined) patch.accessDuration = input.access.duration;
      if (input.access.distanceKm !== undefined) {
        patch.accessDistanceKm = this.toNumeric(input.access.distanceKm);
      }
    }
    if (input.elevationMeters !== undefined) {
      patch.elevationMeters = input.elevationMeters;
    }
    if (input.images !== undefined) patch.images = input.images;
    if (input.guideRequired !== undefined) patch.guideRequired = input.guideRequired;
    if (input.simaksi !== undefined) {
      let simaksiContentChanged = false;
      if (
        input.simaksi.required !== undefined &&
        input.simaksi.required !== (existing.simaksiRequired ?? false)
      ) {
        patch.simaksiRequired = input.simaksi.required;
        simaksiContentChanged = true;
      }
      if (
        input.simaksi.url !== undefined &&
        input.simaksi.url !== (existing.simaksiUrl ?? null)
      ) {
        patch.simaksiUrl = input.simaksi.url;
        simaksiContentChanged = true;
      }
      if (
        input.simaksi.provider !== undefined &&
        input.simaksi.provider !== (existing.simaksiProvider ?? null)
      ) {
        patch.simaksiProvider = input.simaksi.provider;
        simaksiContentChanged = true;
      }
      if (
        input.simaksi.feeWeekday !== undefined &&
        input.simaksi.feeWeekday !== (existing.simaksiFeeWeekday ?? null)
      ) {
        patch.simaksiFeeWeekday = input.simaksi.feeWeekday;
        simaksiContentChanged = true;
      }
      if (
        input.simaksi.feeWeekend !== undefined &&
        input.simaksi.feeWeekend !== (existing.simaksiFeeWeekend ?? null)
      ) {
        patch.simaksiFeeWeekend = input.simaksi.feeWeekend;
        simaksiContentChanged = true;
      }
      if (
        input.simaksi.quotaInfo !== undefined &&
        input.simaksi.quotaInfo !== (existing.simaksiQuotaInfo ?? null)
      ) {
        patch.simaksiQuotaInfo = input.simaksi.quotaInfo;
        simaksiContentChanged = true;
      }
      if (input.simaksi.requirements !== undefined) {
        const nextReqs = this.normalizeSimaksiRequirements(
          input.simaksi.requirements,
        );
        const prevReqs = existing.simaksiRequirements ?? [];
        const sameReqs =
          nextReqs.length === prevReqs.length &&
          nextReqs.every((item, idx) => item === prevReqs[idx]);
        if (!sameReqs) {
          patch.simaksiRequirements = nextReqs;
          simaksiContentChanged = true;
        }
      }
      if (
        input.simaksi.notes !== undefined &&
        input.simaksi.notes !== (existing.simaksiNotes ?? null)
      ) {
        patch.simaksiNotes = input.simaksi.notes;
        simaksiContentChanged = true;
      }

      if (simaksiContentChanged) {
        const incomingVerifiedAt = this.toDateOrNull(input.simaksi.verifiedAt);
        const existingVerifiedAt = existing.simaksiVerifiedAt ?? null;
        const isUnchangedOldTimestamp =
          incomingVerifiedAt !== null &&
          existingVerifiedAt !== null &&
          incomingVerifiedAt.getTime() === existingVerifiedAt.getTime();
        if (input.simaksi.verifiedAt === undefined || isUnchangedOldTimestamp) {
          patch.simaksiVerifiedAt = null;
        } else {
          patch.simaksiVerifiedAt = incomingVerifiedAt;
        }
      } else if (input.simaksi.verifiedAt !== undefined) {
        patch.simaksiVerifiedAt = this.toDateOrNull(input.simaksi.verifiedAt);
      }
    }
    if (input.status !== undefined) patch.status = input.status;

    const updated = await destinationRepository.update(id, patch);
    if (!updated) throw new NotFoundError("Destinasi tidak ditemukan");

    if (categoryIds !== undefined) {
      await destinationRepository.replaceCategories(id, categoryIds);
    }

    return this.getById(id);
  }

  async delete(id: string): Promise<{ id: string; deleted: true }> {
    const existing = await destinationRepository.findById(id);
    if (!existing) throw new NotFoundError("Destinasi tidak ditemukan");
    const deleted = await destinationRepository.delete(id);
    if (!deleted) throw new NotFoundError("Gagal menghapus destinasi");
    return { id, deleted: true };
  }
}

export const destinationService = new DestinationService();
