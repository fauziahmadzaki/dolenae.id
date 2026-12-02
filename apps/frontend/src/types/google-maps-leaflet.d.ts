import type * as L from "leaflet";

declare module "leaflet" {
  interface GoogleMutantOptions extends L.GridLayerOptions {
    type: "roadmap" | "satellite" | "terrain" | "hybrid";
    maxZoom?: number;
  }

  namespace gridLayer {
    function googleMutant(options: GoogleMutantOptions): L.GridLayer;
  }
}

declare global {
  interface Window {
    L?: typeof L;
    gm_authFailure?: () => void;
  }
}
