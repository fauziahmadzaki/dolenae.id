"use client";

import type * as LeafletTypes from "leaflet";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  getGoogleMapsApiKey,
  GOOGLE_BASEMAP_OPTIONS,
  hasGoogleMapsAuthFailed,
  loadGoogleMapsApi,
  subscribeGoogleMapsAuthFailure,
  type GoogleBasemapType,
} from "~/lib/google-maps";
import { cn } from "~/lib/cn";

const OSM_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export type GoogleMutantCtor = new (options: {
  type: GoogleBasemapType;
  maxZoom?: number;
  maxNativeZoom?: number;
}) => LeafletTypes.GridLayer;

export function resolveGoogleMutantConstructor(
  mutantMod: unknown,
  leafletLib: unknown,
): GoogleMutantCtor | null {
  const mod = mutantMod as {
    default?: unknown;
    L?: { GridLayer?: { GoogleMutant?: unknown } };
  } | null;
  const leaflet = leafletLib as {
    GridLayer?: { GoogleMutant?: unknown };
  } | null;

  const candidates = [
    mod?.default,
    mod?.L?.GridLayer?.GoogleMutant,
    leaflet?.GridLayer?.GoogleMutant,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "function") {
      return candidate as GoogleMutantCtor;
    }
  }
  return null;
}

export interface PendingGoogleMutantMount<TLayer> {
  promise: Promise<{ ready: boolean; layer: TLayer | null }>;
  cancel: () => void;
}

type TileImageLike = {
  tagName?: string;
  complete?: boolean;
  naturalWidth?: number;
  isConnected?: boolean;
  addEventListener?: (event: string, listener: () => void) => unknown;
  removeEventListener?: (event: string, listener: () => void) => unknown;
};

type TileElementLike = TileImageLike & {
  querySelectorAll?: (selector: string) => Iterable<TileImageLike>;
  contains?: (node: never) => boolean;
};

type TileContainerLike = TileElementLike & {
  contains?: (node: unknown) => boolean;
};

function isImageStillInCandidate(
  img: TileImageLike,
  candidate: {
    getContainer?: () => TileElementLike | null | undefined;
  } | null,
): boolean {
  if (typeof img.isConnected === "boolean" && !img.isConnected) {
    return false;
  }
  if (candidate && typeof candidate.getContainer === "function") {
    const container = candidate.getContainer() as
      | TileContainerLike
      | null
      | undefined;
    if (container && typeof container.contains === "function") {
      return Boolean(container.contains(img));
    }
  }
  return true;
}

type MutantInternalLike = {
  onRemove?: (map: unknown) => unknown;
  _observer?: { disconnect?: () => unknown } | null;
  _mutantContainer?: { remove?: () => unknown } | null;
  _logoContainer?: { remove?: () => unknown } | null;
  _attributionContainer?: { remove?: () => unknown } | null;
  _container?: { remove?: () => unknown } | null;
};

function extractTileImages(root: unknown): TileImageLike[] {
  if (!root || typeof root !== "object") return [];
  const el = root as TileElementLike;
  const results: TileImageLike[] = [];
  if (typeof el.tagName === "string" && el.tagName.toUpperCase() === "IMG") {
    results.push(el);
  }
  if (typeof el.querySelectorAll === "function") {
    for (const img of el.querySelectorAll("img")) {
      if (img && typeof img === "object") {
        results.push(img);
      }
    }
  }
  return results;
}

function cleanupPartialMutantDom(mutantObj: MutantInternalLike): void {
  try {
    mutantObj._observer?.disconnect?.();
  } catch {
    // Abaikan error disconnect observer saat inisialisasi sebagian.
  }
  for (const key of [
    "_mutantContainer",
    "_logoContainer",
    "_attributionContainer",
    "_container",
  ] as const) {
    try {
      mutantObj[key]?.remove?.();
    } catch {
      // Abaikan error remove container saat inisialisasi sebagian.
    }
  }
}

export function mountGoogleMutantUntilReady<
  TMap,
  TLayer,
  TMutant extends TLayer & {
    addTo: (map: TMap) => unknown;
    on: (
      event: string,
      listener: (event?: { tile?: unknown }) => void,
    ) => unknown;
    off: (
      event: string,
      listener: (event?: { tile?: unknown }) => void,
    ) => unknown;
    setZIndex?: (zIndex: number) => unknown;
    getContainer?: () => TileElementLike | null | undefined;
  },
>(options: {
  map: TMap & {
    removeLayer: (layer: TLayer) => unknown;
    hasLayer?: (layer: TLayer) => boolean;
  };
  currentLayer: TLayer | null;
  createMutant: () => TMutant;
  timeoutMs?: number;
  subscribeAuthFailure?: (listener: () => void) => () => void;
  hasAuthFailed?: () => boolean;
  onReady?: (layer: TMutant) => void;
}): PendingGoogleMutantMount<TMutant> {
  if (options.hasAuthFailed?.()) {
    return {
      promise: Promise.resolve({ ready: false, layer: null }),
      cancel: () => {},
    };
  }

  let cancelFn: () => void = () => {};

  const promise = new Promise<{ ready: boolean; layer: TMutant | null }>(
    (resolve) => {
      let settled = false;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      let unsubscribeAuth: (() => void) | null = null;
      let mutant: TMutant | null = null;
      let listenersAttached = false;
      const trackedImages = new Map<
        TileImageLike,
        { onLoad: () => void; onError: () => void }
      >();

      const untrackImage = (img: TileImageLike) => {
        const handlers = trackedImages.get(img);
        if (!handlers) return;
        trackedImages.delete(img);
        if (typeof img.removeEventListener === "function") {
          try {
            img.removeEventListener("load", handlers.onLoad);
            img.removeEventListener("error", handlers.onError);
          } catch {
            // Abaikan error pelepasan listener gambar.
          }
        }
      };

      const detach = () => {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        unsubscribeAuth?.();
        unsubscribeAuth = null;
        for (const img of [...trackedImages.keys()]) {
          untrackImage(img);
        }
        if (mutant && listenersAttached) {
          try {
            mutant.off("tileload", handleTileLoad);
            mutant.off("load", handleLayerLoad);
            mutant.off("tileunload", handleTileUnload);
          } catch {
            // Abaikan error pelepasan listener.
          }
          listenersAttached = false;
        }
      };

      const rollback = () => {
        if (settled) return;
        settled = true;
        detach();
        if (mutant) {
          try {
            options.map.removeLayer(mutant);
          } catch {
            // Abaikan error pelepasan layer kandidat.
          }
          if (options.map.hasLayer?.(mutant)) {
            const mutantInternal = mutant as unknown as MutantInternalLike;
            mutantInternal.onRemove = function noopOnRemove() {
              cleanupPartialMutantDom(mutantInternal);
              return this;
            };
            try {
              options.map.removeLayer(mutant);
            } catch {
              // Abaikan error pelepasan ulang layer kandidat.
            }
          }
        }
        resolve({ ready: false, layer: null });
      };

      const promote = () => {
        if (settled) return;
        if (options.hasAuthFailed?.()) {
          rollback();
          return;
        }
        settled = true;
        detach();
        if (options.currentLayer && options.currentLayer !== mutant) {
          try {
            options.map.removeLayer(options.currentLayer);
          } catch {
            // Abaikan jika layer sebelumnya sudah dilepas.
          }
        }
        if (mutant) {
          options.onReady?.(mutant);
        }
        resolve({ ready: true, layer: mutant });
      };

      const inspectTileImages = (images: TileImageLike[]) => {
        if (settled) return;
        for (const img of images) {
          if (!isImageStillInCandidate(img, mutant)) {
            continue;
          }
          if (
            img.complete === true &&
            typeof img.naturalWidth === "number" &&
            img.naturalWidth > 0
          ) {
            promote();
            return;
          }
          if (
            !img.complete &&
            !trackedImages.has(img) &&
            typeof img.addEventListener === "function"
          ) {
            const onLoad = () => {
              untrackImage(img);
              if (
                !settled &&
                isImageStillInCandidate(img, mutant) &&
                typeof img.naturalWidth === "number" &&
                img.naturalWidth > 0
              ) {
                promote();
              }
            };
            const onError = () => {
              untrackImage(img);
            };
            trackedImages.set(img, { onLoad, onError });
            img.addEventListener("load", onLoad);
            img.addEventListener("error", onError);
          }
        }
      };

      const handleTileLoad = (event?: { tile?: unknown }) => {
        if (settled) return;
        inspectTileImages(extractTileImages(event?.tile));
      };

      const handleLayerLoad = () => {
        if (settled || !mutant || typeof mutant.getContainer !== "function") {
          return;
        }
        inspectTileImages(extractTileImages(mutant.getContainer()));
      };

      const handleTileUnload = (event?: { tile?: unknown }) => {
        for (const img of extractTileImages(event?.tile)) {
          untrackImage(img);
        }
      };

      cancelFn = rollback;

      try {
        mutant = options.createMutant();
        const mutantInternal = mutant as unknown as MutantInternalLike;
        const origOnRemove =
          typeof mutantInternal.onRemove === "function"
            ? mutantInternal.onRemove
            : null;
        if (origOnRemove) {
          mutantInternal.onRemove = function safeOnRemove(targetMap: unknown) {
            try {
              return origOnRemove.call(this, targetMap);
            } catch {
              cleanupPartialMutantDom(mutantInternal);
              return this;
            }
          };
        }

        if (typeof mutant.setZIndex === "function") {
          mutant.setZIndex(1);
        }
        mutant.on("tileload", handleTileLoad);
        mutant.on("load", handleLayerLoad);
        mutant.on("tileunload", handleTileUnload);
        listenersAttached = true;

        if (options.subscribeAuthFailure) {
          unsubscribeAuth = options.subscribeAuthFailure(() => {
            rollback();
          });
        }

        const timeoutMs = options.timeoutMs ?? 10_000;
        timeoutId = setTimeout(() => {
          rollback();
        }, timeoutMs);

        mutant.addTo(options.map);

        if (options.hasAuthFailed?.()) {
          rollback();
        }
      } catch {
        rollback();
      }
    },
  );

  return { promise, cancel: cancelFn };
}

export function useLeafletBasemap(options: {
  mapRef: RefObject<LeafletTypes.Map | null>;
  mapReady: boolean;
  basemapType: GoogleBasemapType;
}): { googleActive: boolean } {
  const { mapRef, mapReady, basemapType } = options;
  const [googleActive, setGoogleActive] = useState(false);
  const basemapLayerRef = useRef<LeafletTypes.Layer | null>(null);
  const osmMountedRef = useRef(false);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;

    let cancelled = false;
    let pendingMount: PendingGoogleMutantMount<LeafletTypes.Layer> | null =
      null;

    const mountOsm = async () => {
      if (osmMountedRef.current && basemapLayerRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !mapRef.current) return;
      if (basemapLayerRef.current) {
        mapRef.current.removeLayer(basemapLayerRef.current);
      }
      const osm = L.tileLayer(OSM_TILE_URL, {
        maxZoom: 19,
        attribution: OSM_ATTRIBUTION,
      }).addTo(mapRef.current);
      basemapLayerRef.current = osm;
      osmMountedRef.current = true;
    };

    const mountGoogleOrFallback = async () => {
      await mountOsm();
      if (cancelled || !mapRef.current) return;

      const apiKey = getGoogleMapsApiKey(
        process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
      );
      if (!apiKey || hasGoogleMapsAuthFailed()) {
        setGoogleActive(false);
        return;
      }

      const loaded = await loadGoogleMapsApi(apiKey);
      if (cancelled || !mapRef.current) return;
      if (!loaded || hasGoogleMapsAuthFailed()) {
        setGoogleActive(false);
        return;
      }

      const L = (await import("leaflet")).default;
      if (cancelled || !mapRef.current) return;
      window.L = L;

      try {
        const mutantMod = await import("leaflet.gridlayer.googlemutant");
        if (cancelled || !mapRef.current || hasGoogleMapsAuthFailed()) return;

        const GoogleMutantCtor = resolveGoogleMutantConstructor(mutantMod, L);
        if (!GoogleMutantCtor) {
          setGoogleActive(false);
          return;
        }

        pendingMount = mountGoogleMutantUntilReady({
          map: mapRef.current,
          currentLayer: basemapLayerRef.current,
          createMutant: () =>
            new GoogleMutantCtor({
              type: basemapType,
              maxZoom: 20,
              maxNativeZoom: 21,
            }),
          subscribeAuthFailure: subscribeGoogleMapsAuthFailure,
          hasAuthFailed: hasGoogleMapsAuthFailed,
          onReady: (layer) => {
            if (cancelled) return;
            basemapLayerRef.current = layer;
            osmMountedRef.current = false;
          },
        });

        const result = await pendingMount.promise;
        pendingMount = null;
        if (cancelled) return;
        setGoogleActive(result.ready);
      } catch {
        // Pertahankan layer OSM yang sudah aktif bila GoogleMutant gagal dimuat atau dipasang.
        if (!cancelled) {
          setGoogleActive(false);
        }
      }
    };

    const unsubscribe = subscribeGoogleMapsAuthFailure(() => {
      if (cancelled) return;
      setGoogleActive(false);
      void mountOsm();
    });

    void mountGoogleOrFallback();

    return () => {
      cancelled = true;
      pendingMount?.cancel();
      pendingMount = null;
      unsubscribe();
      if (basemapLayerRef.current && mapRef.current) {
        try {
          mapRef.current.removeLayer(basemapLayerRef.current);
        } catch {
          // Abaikan jika map sudah dilepas.
        }
        basemapLayerRef.current = null;
        osmMountedRef.current = false;
      }
    };
  }, [mapRef, mapReady, basemapType]);

  return { googleActive };
}

function stopMapEvent(event: React.SyntheticEvent) {
  event.stopPropagation();
}

export function BasemapSwitcher({
  value,
  onChange,
  visible,
}: {
  value: GoogleBasemapType;
  onChange: (next: GoogleBasemapType) => void;
  visible: boolean;
}) {
  if (!visible) return null;

  return (
    <div
      role="group"
      aria-label="Jenis tampilan peta"
      onClick={stopMapEvent}
      onPointerDown={stopMapEvent}
      onMouseDown={stopMapEvent}
      onDoubleClick={stopMapEvent}
      onWheel={stopMapEvent}
      className="absolute top-3 left-14 z-[450] inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface/95 p-1 shadow-md backdrop-blur-sm"
    >
      {GOOGLE_BASEMAP_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={(event) => {
              event.stopPropagation();
              onChange(option.value);
            }}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              active
                ? "bg-primary text-canvas"
                : "text-ink hover:bg-canvas-subtle",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
