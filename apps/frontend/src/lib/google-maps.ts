export type GoogleBasemapType = "terrain" | "roadmap" | "hybrid";

export const DEFAULT_GOOGLE_BASEMAP: GoogleBasemapType = "terrain";

export const GOOGLE_BASEMAP_OPTIONS: ReadonlyArray<{
  value: GoogleBasemapType;
  label: string;
}> = [
  { value: "terrain", label: "Terrain" },
  { value: "roadmap", label: "Peta" },
  { value: "hybrid", label: "Satelit" },
];

export interface DestinationMapUrls {
  provider: "google" | "osm";
  embedUrl: string;
  externalUrl: string;
}

const API_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;
const CALLBACK_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function getGoogleMapsApiKey(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !API_KEY_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function buildGoogleMapsScriptUrl(
  apiKey: string,
  callbackName: string,
): string {
  const validKey = getGoogleMapsApiKey(apiKey);
  if (!validKey) {
    throw new Error("Invalid Google Maps API key format.");
  }
  if (!CALLBACK_NAME_PATTERN.test(callbackName)) {
    throw new Error("Invalid Google Maps callback name.");
  }
  const params = new URLSearchParams({
    key: validKey,
    callback: callbackName,
    v: "weekly",
  });
  return `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
}

export function buildDestinationMapUrls(input: {
  latitude: number;
  longitude: number;
  apiKey?: string | null;
}): DestinationMapUrls | null {
  const { latitude, longitude, apiKey } = input;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const validKey = getGoogleMapsApiKey(apiKey);
  if (validKey) {
    const embedParams = new URLSearchParams({
      key: validKey,
      q: `${latitude},${longitude}`,
      zoom: "14",
      maptype: "roadmap",
    });
    const externalParams = new URLSearchParams({
      api: "1",
      query: `${latitude},${longitude}`,
    });
    return {
      provider: "google",
      embedUrl: `https://www.google.com/maps/embed/v1/place?${embedParams.toString()}`,
      externalUrl: `https://www.google.com/maps/search/?${externalParams.toString()}`,
    };
  }

  const bbox = [
    longitude - 0.025,
    latitude - 0.012,
    longitude + 0.025,
    latitude + 0.012,
  ].join(",");
  const osmEmbedParams = new URLSearchParams({
    bbox,
    layer: "mapnik",
    marker: `${latitude},${longitude}`,
  });
  return {
    provider: "osm",
    embedUrl: `https://www.openstreetmap.org/export/embed.html?${osmEmbedParams.toString()}`,
    externalUrl: `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=14/${latitude}/${longitude}`,
  };
}

let inFlightLoad: Promise<boolean> | null = null;
let loadedKey: string | null = null;
let authFailed = false;
let authHookInstalled = false;
const authFailureListeners = new Set<() => void>();

function ensureAuthFailureHook(): void {
  if (typeof window === "undefined" || authHookInstalled) return;
  authHookInstalled = true;
  const previous = window.gm_authFailure;
  window.gm_authFailure = () => {
    authFailed = true;
    for (const listener of authFailureListeners) {
      try {
        listener();
      } catch {
        // Ignore listener errors.
      }
    }
    if (typeof previous === "function") {
      previous();
    }
  };
}

export function hasGoogleMapsAuthFailed(): boolean {
  return authFailed;
}

export function subscribeGoogleMapsAuthFailure(
  listener: () => void,
): () => void {
  authFailureListeners.add(listener);
  return () => {
    authFailureListeners.delete(listener);
  };
}

type WindowWithGoogleMaps = Window & {
  google?: {
    maps?: {
      Map?: unknown;
      MaxZoomService?: unknown;
    };
  };
  [callbackName: string]: unknown;
};

function isGoogleMapsReady(): boolean {
  if (typeof window === "undefined") return false;
  const maps = (window as unknown as WindowWithGoogleMaps).google?.maps;
  return Boolean(maps && typeof maps.Map === "function" && maps.MaxZoomService);
}

let attemptSeq = 0;

export function loadGoogleMapsApi(
  apiKey: string,
  timeoutMs = 10_000,
): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }
  const validKey = getGoogleMapsApiKey(apiKey);
  if (!validKey || authFailed) {
    return Promise.resolve(false);
  }

  ensureAuthFailureHook();

  if (loadedKey === validKey && isGoogleMapsReady()) {
    return Promise.resolve(true);
  }
  if (isGoogleMapsReady()) {
    loadedKey = validKey;
    return Promise.resolve(true);
  }
  if (inFlightLoad) {
    return inFlightLoad;
  }

  const callbackName = `__dolenaeGoogleMapsInit_${++attemptSeq}`;
  let scriptUrl: string;
  try {
    scriptUrl = buildGoogleMapsScriptUrl(validKey, callbackName);
  } catch {
    return Promise.resolve(false);
  }

  let task: Promise<boolean>;
  task = new Promise<boolean>((resolve) => {
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const script = document.createElement("script");

    const win = window as unknown as WindowWithGoogleMaps;

    const cleanup = (removeScript: boolean) => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      unsubscribeAuth();
      if (callbackName in win) {
        delete win[callbackName];
      }
      script.onload = null;
      script.onerror = null;
      if (removeScript) {
        script.remove();
      }
    };

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      cleanup(!ok);
      if (ok) {
        loadedKey = validKey;
      } else if (inFlightLoad === task) {
        inFlightLoad = null;
      }
      resolve(ok);
    };

    const unsubscribeAuth = subscribeGoogleMapsAuthFailure(() => {
      finish(false);
    });

    win[callbackName] = () => {
      finish(!authFailed && isGoogleMapsReady());
    };

    script.src = scriptUrl;
    script.async = true;
    script.defer = true;
    script.onerror = () => finish(false);

    timeoutId = setTimeout(() => {
      finish(false);
    }, timeoutMs);

    document.head.appendChild(script);
  }).finally(() => {
    if (inFlightLoad === task) {
      inFlightLoad = null;
    }
  });

  inFlightLoad = task;
  return task;
}

export function resetGoogleMapsLoaderForTest(): void {
  attemptSeq = 0;
  inFlightLoad = null;
  loadedKey = null;
  authFailed = false;
  authHookInstalled = false;
  authFailureListeners.clear();
}
