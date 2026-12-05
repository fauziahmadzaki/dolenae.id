import { AppConfig } from "../config/AppConfig";
import type { FacilityPlaceSearchItem } from "../types/facility";
import { AppError } from "../utils/errors";
import { GOOGLE_PLACE_ID_RE } from "../utils/url";

interface GooglePlacesSearchResponse {
  places?: Array<{
    id?: unknown;
    displayName?: { text?: unknown };
    formattedAddress?: unknown;
    types?: unknown;
  }>;
}

export interface GooglePlacesSearchOptions {
  textQuery: string;
  locationBias?: { latitude: number; longitude: number };
}

export interface GooglePlacesServiceDeps {
  fetchFn?: typeof fetch;
  apiKey?: string;
  timeoutMs?: number;
}

export class GooglePlacesService {
  private static readonly SEARCH_TEXT_URL =
    "https://places.googleapis.com/v1/places:searchText";
  private static readonly FIELD_MASK =
    "places.id,places.displayName,places.formattedAddress,places.types";

  constructor(private readonly defaultDeps: GooglePlacesServiceDeps = {}) {}

  async searchText(
    options: GooglePlacesSearchOptions,
    deps: GooglePlacesServiceDeps = {},
  ): Promise<{ items: FacilityPlaceSearchItem[] }> {
    const config = AppConfig.load();
    const apiKey = (
      deps.apiKey ??
      this.defaultDeps.apiKey ??
      config.googlePlacesApiKey
    ).trim();
    if (!apiKey) {
      throw new AppError(
        503,
        "PLACES_NOT_CONFIGURED",
        "Layanan pencarian Google Places belum dikonfigurasi",
      );
    }

    const timeoutMs =
      deps.timeoutMs ?? this.defaultDeps.timeoutMs ?? config.placesTimeoutMs;
    const fetchFn = deps.fetchFn ?? this.defaultDeps.fetchFn ?? fetch;

    const body: Record<string, unknown> = {
      textQuery: options.textQuery,
      languageCode: "id",
      regionCode: "ID",
      maxResultCount: 8,
    };
    if (options.locationBias) {
      body.locationBias = {
        circle: {
          center: {
            latitude: options.locationBias.latitude,
            longitude: options.locationBias.longitude,
          },
          radius: 25000,
        },
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(GooglePlacesService.SEARCH_TEXT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": GooglePlacesService.FIELD_MASK,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new AppError(
          502,
          "PLACES_UPSTREAM_ERROR",
          "Gagal mengambil data dari Google Places",
        );
      }

      const payload = (await response.json()) as GooglePlacesSearchResponse;
      const rawPlaces = Array.isArray(payload.places) ? payload.places : [];
      const items: FacilityPlaceSearchItem[] = [];

      for (const place of rawPlaces) {
        const placeId = typeof place.id === "string" ? place.id.trim() : "";
        if (!GOOGLE_PLACE_ID_RE.test(placeId)) continue;

        const name =
          typeof place.displayName?.text === "string"
            ? place.displayName.text.trim()
            : "";
        if (!name) continue;

        const formattedAddress =
          typeof place.formattedAddress === "string" &&
          place.formattedAddress.trim()
            ? place.formattedAddress.trim()
            : null;

        const primaryType =
          Array.isArray(place.types) &&
          typeof place.types[0] === "string" &&
          place.types[0].trim()
            ? place.types[0].trim()
            : null;

        items.push({
          placeId,
          name,
          formattedAddress,
          primaryType,
        });
      }

      return { items };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new AppError(
          504,
          "PLACES_TIMEOUT",
          "Permintaan ke Google Places habis waktu",
        );
      }
      throw new AppError(
        502,
        "PLACES_UPSTREAM_ERROR",
        "Gagal mengambil data dari Google Places",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export const googlePlacesService = new GooglePlacesService();
