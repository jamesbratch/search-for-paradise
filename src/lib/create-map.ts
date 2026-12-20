import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";

// MapLibre locates its worker relative to its own module URL, which bundling breaks.
setWorkerUrl(
  new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
);

/** Browser only: import this from components loaded with `ssr: false`. */
export const createMap = (container: HTMLElement) =>
  new MapLibreMap({
    container,
    style: MAP_STYLE_URL,
    // Never collapse the OpenStreetMap credit behind an "i" button.
    attributionControl: { compact: false },
  });
