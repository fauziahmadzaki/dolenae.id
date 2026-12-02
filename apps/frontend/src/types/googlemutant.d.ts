declare module "leaflet.gridlayer.googlemutant" {
  import type * as L from "leaflet";

  export type GoogleMutantType = "roadmap" | "satellite" | "terrain" | "hybrid";

  export interface GoogleMutantOptions extends L.GridLayerOptions {
    type?: GoogleMutantType;
    maxNativeZoom?: number;
  }

  export class GoogleMutant extends L.GridLayer {
    constructor(options?: GoogleMutantOptions);
  }

  export default GoogleMutant;
}
