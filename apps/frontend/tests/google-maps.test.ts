import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  mountGoogleMutantUntilReady,
  resolveGoogleMutantConstructor,
} from "../src/components/map/basemap-control";
import {
  buildDestinationMapUrls,
  buildGoogleMapsScriptUrl,
  DEFAULT_GOOGLE_BASEMAP,
  getGoogleMapsApiKey,
  GOOGLE_BASEMAP_OPTIONS,
  hasGoogleMapsAuthFailed,
  loadGoogleMapsApi,
  resetGoogleMapsLoaderForTest,
  subscribeGoogleMapsAuthFailure,
} from "../src/lib/google-maps";

describe("google-maps helpers & loader", () => {
  afterEach(() => {
    resetGoogleMapsLoaderForTest();
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).document;
  });

  it("defaults to terrain and exposes Terrain/Peta/Satelit options", () => {
    assert.equal(DEFAULT_GOOGLE_BASEMAP, "terrain");
    assert.deepEqual(
      GOOGLE_BASEMAP_OPTIONS.map((o) => o.value),
      ["terrain", "roadmap", "hybrid"],
    );
  });

  it("validates API keys strictly", () => {
    assert.equal(getGoogleMapsApiKey("  AIzaSyDemo_Key-123  "), "AIzaSyDemo_Key-123");
    for (const bad of [null, undefined, "", "   ", "AIza bad", "AIza&evil=1", "AIza/123"]) {
      assert.equal(getGoogleMapsApiKey(bad), null);
    }
  });

  it("builds Google Maps JS script URL without loading=async", () => {
    const url = buildGoogleMapsScriptUrl("AIzaSyDemo_Key-123", "__initMaps");
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://maps.googleapis.com");
    assert.equal(parsed.pathname, "/maps/api/js");
    assert.equal(parsed.searchParams.get("key"), "AIzaSyDemo_Key-123");
    assert.equal(parsed.searchParams.get("callback"), "__initMaps");
    assert.equal(parsed.searchParams.get("v"), "weekly");
    assert.equal(parsed.searchParams.has("loading"), false);

    assert.throws(() => buildGoogleMapsScriptUrl("bad key", "__initMaps"));
    assert.throws(() => buildGoogleMapsScriptUrl("AIzaSyDemo", "bad-callback"));
  });

  it("builds Google Embed v1 (roadmap) or OSM fallback destination URLs", () => {
    const googleUrls = buildDestinationMapUrls({
      latitude: -7.9425,
      longitude: 112.953,
      apiKey: "AIzaSyDemo_Key-123",
    });
    assert.ok(googleUrls);
    assert.equal(googleUrls.provider, "google");
    const embed = new URL(googleUrls.embedUrl);
    assert.equal(embed.pathname, "/maps/embed/v1/place");
    assert.equal(embed.searchParams.get("maptype"), "roadmap");
    assert.equal(embed.searchParams.get("zoom"), "14");
    assert.equal(embed.searchParams.get("q"), "-7.9425,112.953");
    assert.match(googleUrls.externalUrl, /^https:\/\/www\.google\.com\/maps\/search\/\?/);

    const osmUrls = buildDestinationMapUrls({
      latitude: -7.9425,
      longitude: 112.953,
      apiKey: "",
    });
    assert.ok(osmUrls);
    assert.equal(osmUrls.provider, "osm");
    assert.match(osmUrls.embedUrl, /^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?/);
    assert.match(osmUrls.externalUrl, /^https:\/\/www\.openstreetmap\.org\/\?mlat=/);

    assert.equal(
      buildDestinationMapUrls({ latitude: 91, longitude: 112.95, apiKey: "AIzaSyDemo" }),
      null,
    );
    assert.equal(
      buildDestinationMapUrls({ latitude: -7.9, longitude: 181, apiKey: "AIzaSyDemo" }),
      null,
    );
    assert.equal(
      buildDestinationMapUrls({ latitude: Number.NaN, longitude: 112.95, apiKey: "AIzaSyDemo" }),
      null,
    );
  });

  it("dedupes concurrent loads and falls back immediately on gm_authFailure", async () => {
    const appendedScripts: Array<{
      src: string;
      onerror?: (() => void) | null;
      remove: () => void;
    }> = [];
    const fakeWindow: Record<string, unknown> = {};
    (globalThis as Record<string, unknown>).window = fakeWindow;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({
        src: "",
        async: false,
        defer: false,
        onerror: null,
        remove: () => {},
      }),
      head: {
        appendChild: (el: {
          src: string;
          onerror?: (() => void) | null;
          remove: () => void;
        }) => {
          appendedScripts.push(el);
        },
      },
    };

    let authNotifications = 0;
    const unsub = subscribeGoogleMapsAuthFailure(() => {
      authNotifications++;
    });

    const p1 = loadGoogleMapsApi("AIzaSyDemo_Key-123", 5_000);
    const p2 = loadGoogleMapsApi("AIzaSyDemo_Key-123", 5_000);
    assert.equal(appendedScripts.length, 1);

    const authHook = fakeWindow.gm_authFailure as () => void;
    assert.equal(typeof authHook, "function");
    authHook();

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1, false);
    assert.equal(r2, false);
    assert.equal(hasGoogleMapsAuthFailed(), true);
    assert.equal(authNotifications, 1);

    // Subsequent load immediately returns false without appending script
    assert.equal(await loadGoogleMapsApi("AIzaSyDemo_Key-123", 5_000), false);
    assert.equal(appendedScripts.length, 1);
    unsub();
  });

  it("uses monotonic callbacks, removes failed scripts, and retries cleanly after timeout/error", async () => {
    interface MockScript {
      src: string;
      async: boolean;
      defer: boolean;
      onload: (() => void) | null;
      onerror: (() => void) | null;
      removed: boolean;
      remove: () => void;
    }
    const scripts: MockScript[] = [];
    const fakeWindow: Record<string, unknown> = {};
    (globalThis as Record<string, unknown>).window = fakeWindow;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => {
        const script: MockScript = {
          src: "",
          async: false,
          defer: false,
          onload: null,
          onerror: null,
          removed: false,
          remove: () => {
            script.removed = true;
          },
        };
        return script;
      },
      head: {
        appendChild: (el: MockScript) => {
          scripts.push(el);
        },
      },
    };

    // 1. Timeout on first attempt
    const timedOut = await loadGoogleMapsApi("AIzaSyDemo_Key-123", 15);
    assert.equal(timedOut, false);
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].removed, true);
    const cb1 = new URL(scripts[0].src).searchParams.get("callback");
    assert.equal(cb1, "__dolenaeGoogleMapsInit_1");
    assert.equal(cb1 in fakeWindow, false);

    // 2. Network error on second attempt
    const errPromise = loadGoogleMapsApi("AIzaSyDemo_Key-123", 5_000);
    assert.equal(scripts.length, 2);
    const cb2 = new URL(scripts[1].src).searchParams.get("callback");
    assert.equal(cb2, "__dolenaeGoogleMapsInit_2");
    scripts[1].onerror?.();
    assert.equal(await errPromise, false);
    assert.equal(scripts[1].removed, true);
    assert.equal(cb2 in fakeWindow, false);

    // 3. Third attempt succeeds
    const okPromise = loadGoogleMapsApi("AIzaSyDemo_Key-123", 5_000);
    assert.equal(scripts.length, 3);
    const cb3 = new URL(scripts[2].src).searchParams.get("callback");
    assert.equal(cb3, "__dolenaeGoogleMapsInit_3");
    fakeWindow.google = {
      maps: {
        Map: function MockMap() {},
        MaxZoomService: function MockMaxZoom() {},
      },
    };
    (fakeWindow[cb3!] as () => void)();
    assert.equal(await okPromise, true);
    assert.equal(scripts[2].removed, false);
    assert.equal(cb3! in fakeWindow, false);
  });

  it("resolves GoogleMutant constructor across ESM/UMD shapes", () => {
    class DefaultMutant {}
    class ModLMutant {}
    class LeafletMutant {}

    assert.equal(
      resolveGoogleMutantConstructor({ default: DefaultMutant }, {}),
      DefaultMutant,
    );
    assert.equal(
      resolveGoogleMutantConstructor(
        { L: { GridLayer: { GoogleMutant: ModLMutant } } },
        {},
      ),
      ModLMutant,
    );
    assert.equal(
      resolveGoogleMutantConstructor(
        {},
        { GridLayer: { GoogleMutant: LeafletMutant } },
      ),
      LeafletMutant,
    );
    assert.equal(resolveGoogleMutantConstructor({}, {}), null);
  });

  it("retains OSM until GoogleMutant emits tileload/load and rolls back on timeout, auth failure, error, or cancel", async () => {
    type FakeImg = {
      tagName: string;
      complete: boolean;
      naturalWidth: number;
      listeners: Map<string, Set<() => void>>;
      addEventListener: (event: string, fn: () => void) => void;
      removeEventListener: (event: string, fn: () => void) => void;
      emit: (event: string) => void;
    };
    type FakeLayer = {
      id: string;
      zIndex?: number;
      listeners: Map<string, Set<(event?: { tile?: unknown }) => void>>;
      addTo: (map: FakeMap) => FakeLayer;
      on: (
        event: string,
        fn: (event?: { tile?: unknown }) => void,
      ) => FakeLayer;
      off: (
        event: string,
        fn: (event?: { tile?: unknown }) => void,
      ) => FakeLayer;
      setZIndex: (z: number) => void;
      getContainer?: () => { contains: (node: unknown) => boolean };
      emit: (event: string, payload?: { tile?: unknown }) => void;
    };
    type FakeMap = {
      layers: Set<{ id: string }>;
      hasLayer: (layer: { id: string }) => boolean;
      removeLayer: (layer: { id: string }) => void;
    };

    const makeImg = (complete: boolean, naturalWidth: number): FakeImg => {
      const listeners = new Map<string, Set<() => void>>();
      return {
        tagName: "IMG",
        complete,
        naturalWidth,
        listeners,
        addEventListener: (event, fn) => {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)!.add(fn);
        },
        removeEventListener: (event, fn) => {
          listeners.get(event)?.delete(fn);
        },
        emit: (event) => {
          for (const fn of [...(listeners.get(event) ?? [])]) {
            fn();
          }
        },
      };
    };

    const makeMap = (initial: { id: string }): FakeMap => {
      const layers = new Set<{ id: string }>([initial]);
      return {
        layers,
        hasLayer: (layer) => layers.has(layer),
        removeLayer: (layer) => {
          layers.delete(layer);
        },
      };
    };

    const makeMutant = (id: string, throwOnAddTo = false): FakeLayer => {
      const listeners = new Map<
        string,
        Set<(event?: { tile?: unknown }) => void>
      >();
      const layer: FakeLayer = {
        id,
        listeners,
        addTo: (map) => {
          if (throwOnAddTo) throw new Error("addTo failed");
          map.layers.add(layer);
          return layer;
        },
        on: (event, fn) => {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)!.add(fn);
          return layer;
        },
        off: (event, fn) => {
          listeners.get(event)?.delete(fn);
          return layer;
        },
        setZIndex: (z) => {
          layer.zIndex = z;
        },
        emit: (event, payload) => {
          for (const fn of [...(listeners.get(event) ?? [])]) {
            fn(payload);
          }
        },
      };
      return layer;
    };

    // 1. Retains OSM immediately after addTo(), then removes OSM once tileload has decoded <img>
    const osm1 = { id: "osm-1" };
    const map1 = makeMap(osm1);
    const mutant1 = makeMutant("google-1");
    let readyLayer: unknown = null;
    const mount1 = mountGoogleMutantUntilReady({
      map: map1,
      currentLayer: osm1,
      createMutant: () => mutant1,
      timeoutMs: 5_000,
      onReady: (layer) => {
        readyLayer = layer;
      },
    });
    assert.equal(map1.layers.has(osm1), true);
    assert.equal(map1.layers.has(mutant1), true);
    assert.equal(mutant1.zIndex, 1);

    mutant1.emit("tileload", { tile: makeImg(true, 256) });
    const res1 = await mount1.promise;
    assert.equal(res1.ready, true);
    assert.equal(res1.layer, mutant1);
    assert.equal(readyLayer, mutant1);
    assert.equal(map1.layers.has(osm1), false);
    assert.equal(map1.layers.has(mutant1), true);
    assert.equal(mutant1.listeners.get("tileload")?.size ?? 0, 0);
    assert.equal(mutant1.listeners.get("load")?.size ?? 0, 0);

    // 2. Timeout before tileload removes candidate Google layer and keeps OSM
    const osm2 = { id: "osm-2" };
    const map2 = makeMap(osm2);
    const mutant2 = makeMutant("google-2");
    const mount2 = mountGoogleMutantUntilReady({
      map: map2,
      currentLayer: osm2,
      createMutant: () => mutant2,
      timeoutMs: 15,
    });
    assert.equal(map2.layers.has(osm2), true);
    assert.equal(map2.layers.has(mutant2), true);
    const res2 = await mount2.promise;
    assert.equal(res2.ready, false);
    assert.equal(res2.layer, null);
    assert.equal(map2.layers.has(osm2), true);
    assert.equal(map2.layers.has(mutant2), false);

    // 3. gm_authFailure while pending rolls back candidate and keeps OSM
    const osm3 = { id: "osm-3" };
    const map3 = makeMap(osm3);
    const mutant3 = makeMutant("google-3");
    let authListener: (() => void) | null = null;
    const mount3 = mountGoogleMutantUntilReady({
      map: map3,
      currentLayer: osm3,
      createMutant: () => mutant3,
      timeoutMs: 5_000,
      subscribeAuthFailure: (listener) => {
        authListener = listener;
        return () => {
          authListener = null;
        };
      },
    });
    assert.equal(map3.layers.has(osm3), true);
    assert.equal(map3.layers.has(mutant3), true);
    authListener!();
    const res3 = await mount3.promise;
    assert.equal(res3.ready, false);
    assert.equal(map3.layers.has(osm3), true);
    assert.equal(map3.layers.has(mutant3), false);

    // 4. Synchronous addTo() throw keeps OSM and returns ready: false
    const osm4 = { id: "osm-4" };
    const map4 = makeMap(osm4);
    const mutant4 = makeMutant("google-4", true);
    const mount4 = mountGoogleMutantUntilReady({
      map: map4,
      currentLayer: osm4,
      createMutant: () => mutant4,
      timeoutMs: 5_000,
    });
    const res4 = await mount4.promise;
    assert.equal(res4.ready, false);
    assert.equal(map4.layers.has(osm4), true);
    assert.equal(map4.layers.has(mutant4), false);

    // 5. Cancel/unmount while pending removes candidate, cleans listeners, keeps OSM
    const osm5 = { id: "osm-5" };
    const map5 = makeMap(osm5);
    const mutant5 = makeMutant("google-5");
    const mount5 = mountGoogleMutantUntilReady({
      map: map5,
      currentLayer: osm5,
      createMutant: () => mutant5,
      timeoutMs: 5_000,
    });
    assert.equal(map5.layers.has(mutant5), true);
    mount5.cancel();
    const res5 = await mount5.promise;
    assert.equal(res5.ready, false);
    assert.equal(map5.layers.has(osm5), true);
    assert.equal(map5.layers.has(mutant5), false);
    assert.equal(mutant5.listeners.get("tileload")?.size ?? 0, 0);

    // 6. tileload with undecoded cloned <img> keeps OSM until img load fires with naturalWidth > 0
    const osm6 = { id: "osm-6" };
    const map6 = makeMap(osm6);
    const mutant6 = makeMutant("google-6");
    let ready6 = false;
    const mount6 = mountGoogleMutantUntilReady({
      map: map6,
      currentLayer: osm6,
      createMutant: () => mutant6,
      timeoutMs: 5_000,
      onReady: () => {
        ready6 = true;
      },
    });
    const undecodedImg = makeImg(false, 0);
    const tileDiv = {
      tagName: "DIV",
      querySelectorAll: () => [undecodedImg],
    };
    mutant6.emit("tileload", { tile: tileDiv });
    assert.equal(ready6, false);
    assert.equal(map6.layers.has(osm6), true);
    assert.equal(undecodedImg.listeners.get("load")?.size ?? 0, 1);

    undecodedImg.complete = true;
    undecodedImg.naturalWidth = 256;
    undecodedImg.emit("load");
    const res6 = await mount6.promise;
    assert.equal(res6.ready, true);
    assert.equal(ready6, true);
    assert.equal(map6.layers.has(osm6), false);
    assert.equal(map6.layers.has(mutant6), true);
    assert.equal(undecodedImg.listeners.get("load")?.size ?? 0, 0);
    assert.equal(undecodedImg.listeners.get("error")?.size ?? 0, 0);

    // 7. tileload with failed/errored <img> never promotes; timeout rolls back candidate and keeps OSM
    const osm7 = { id: "osm-7" };
    const map7 = makeMap(osm7);
    const mutant7 = makeMutant("google-7");
    const mount7 = mountGoogleMutantUntilReady({
      map: map7,
      currentLayer: osm7,
      createMutant: () => mutant7,
      timeoutMs: 20,
    });
    const failedImg = makeImg(true, 0);
    const errorImg = makeImg(false, 0);
    mutant7.emit("tileload", { tile: failedImg });
    mutant7.emit("tileload", { tile: errorImg });
    errorImg.emit("error");
    assert.equal(map7.layers.has(osm7), true);
    assert.equal(errorImg.listeners.get("load")?.size ?? 0, 0);
    const res7 = await mount7.promise;
    assert.equal(res7.ready, false);
    assert.equal(map7.layers.has(osm7), true);
    assert.equal(map7.layers.has(mutant7), false);

    // 8. Partial synchronous addTo() failure on Leaflet-faithful map unregisters candidate cleanly
    const osm8 = { id: "osm-8" };
    const leafletLayers = new Set<{ id: string }>([osm8]);
    let observerDisconnected = false;
    let containerRemoved = false;
    const leafletMap = {
      hasLayer: (layer: { id: string }) => leafletLayers.has(layer),
      removeLayer: (layer: {
        id: string;
        onRemove?: (map: unknown) => unknown;
      }) => {
        if (leafletLayers.has(layer)) {
          layer.onRemove?.(leafletMap);
          leafletLayers.delete(layer);
        }
      },
    };
    const partialMutant = {
      id: "google-8",
      _observer: {
        disconnect: () => {
          observerDisconnected = true;
        },
      },
      _mutantContainer: {
        remove: () => {
          containerRemoved = true;
        },
      },
      on: () => partialMutant,
      off: () => partialMutant,
      onRemove: () => {
        // Simulates GoogleMutant.onRemove throwing when half-initialized
        throw new TypeError("Cannot read properties of undefined");
      },
      addTo: (targetMap: typeof leafletMap) => {
        // Leaflet registers layer in _layers BEFORE calling layer.onAdd()
        leafletLayers.add(partialMutant);
        assert.equal(targetMap, leafletMap);
        throw new Error("onAdd failed midway");
      },
    };
    const mount8 = mountGoogleMutantUntilReady({
      map: leafletMap,
      currentLayer: osm8,
      createMutant: () => partialMutant,
      timeoutMs: 5_000,
    });
    const res8 = await mount8.promise;
    assert.equal(res8.ready, false);
    assert.equal(leafletMap.hasLayer(partialMutant), false);
    assert.equal(leafletMap.hasLayer(osm8), true);
    assert.equal(observerDisconnected, true);
    assert.equal(containerRemoved, true);

    // 9. tileunload detaches image listeners and late load on unloaded tile does not promote Google
    const osm9 = { id: "osm-9" };
    const map9 = makeMap(osm9);
    const containerNodes9 = new Set<unknown>();
    const mutant9 = makeMutant("google-9");
    mutant9.getContainer = () => ({
      contains: (node: unknown) => containerNodes9.has(node),
    });
    let ready9 = false;
    const mount9 = mountGoogleMutantUntilReady({
      map: map9,
      currentLayer: osm9,
      createMutant: () => mutant9,
      timeoutMs: 25,
      onReady: () => {
        ready9 = true;
      },
    });
    const unloadedImg = {
      ...makeImg(false, 0),
      isConnected: true,
    };
    containerNodes9.add(unloadedImg);
    const unloadedTileDiv = {
      tagName: "DIV",
      querySelectorAll: () => [unloadedImg],
    };
    mutant9.emit("tileload", { tile: unloadedTileDiv });
    assert.equal(unloadedImg.listeners.get("load")?.size ?? 0, 1);
    assert.equal(unloadedImg.listeners.get("error")?.size ?? 0, 1);

    // Simulate pan unloading the tile from container
    containerNodes9.delete(unloadedImg);
    unloadedImg.isConnected = false;
    mutant9.emit("tileunload", { tile: unloadedTileDiv });
    assert.equal(unloadedImg.listeners.get("load")?.size ?? 0, 0);
    assert.equal(unloadedImg.listeners.get("error")?.size ?? 0, 0);

    // Late load on the unloaded image must NOT promote Google
    unloadedImg.complete = true;
    unloadedImg.naturalWidth = 256;
    unloadedImg.emit("load");
    assert.equal(ready9, false);
    assert.equal(map9.layers.has(osm9), true);

    // Timeout falls back cleanly and detaches tileunload listener
    const res9 = await mount9.promise;
    assert.equal(res9.ready, false);
    assert.equal(ready9, false);
    assert.equal(map9.layers.has(osm9), true);
    assert.equal(map9.layers.has(mutant9), false);
    assert.equal(mutant9.listeners.get("tileunload")?.size ?? 0, 0);

    // 10. Unloaded tile late load is ignored, then a new connected tile promotes Google cleanly
    const osm10 = { id: "osm-10" };
    const map10 = makeMap(osm10);
    const containerNodes10 = new Set<unknown>();
    const mutant10 = makeMutant("google-10");
    mutant10.getContainer = () => ({
      contains: (node: unknown) => containerNodes10.has(node),
    });
    let ready10 = false;
    const mount10 = mountGoogleMutantUntilReady({
      map: map10,
      currentLayer: osm10,
      createMutant: () => mutant10,
      timeoutMs: 5_000,
      onReady: () => {
        ready10 = true;
      },
    });
    const staleImg = { ...makeImg(false, 0), isConnected: true };
    containerNodes10.add(staleImg);
    mutant10.emit("tileload", { tile: staleImg });
    containerNodes10.delete(staleImg);
    staleImg.isConnected = false;
    // Even without tileunload firing first, container removal prevents promotion on load
    staleImg.complete = true;
    staleImg.naturalWidth = 256;
    staleImg.emit("load");
    assert.equal(ready10, false);
    assert.equal(map10.layers.has(osm10), true);

    const freshImg = { ...makeImg(true, 256), isConnected: true };
    containerNodes10.add(freshImg);
    mutant10.emit("tileload", { tile: freshImg });
    const res10 = await mount10.promise;
    assert.equal(res10.ready, true);
    assert.equal(ready10, true);
    assert.equal(map10.layers.has(osm10), false);
    assert.equal(map10.layers.has(mutant10), true);
  });
});
