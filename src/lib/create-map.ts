import { Map as MapLibreMap, type MapOptions, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { adjustStyle } from "./map-style";

const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";

// MapLibre locates its worker relative to its own module URL, which bundling breaks.
setWorkerUrl(
  new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
);

/**
 * Browser only: import this from components loaded with `ssr: false`. Every map gets
 * the app's look (map-style.ts), applied to the style once fetched. `options` may give
 * another style or transform (the dev preview does).
 */
export const createMap = (
  container: HTMLElement,
  {
    compactAttribution = false,
    ...options
  }: Omit<MapOptions, "container" | "attributionControl"> & {
    /**
     * Small maps only (the route ideas' mini maps): the credit sits behind a
     * tappable "i" button instead of a full line. Large maps always show it in full.
     */
    compactAttribution?: boolean;
  } = {},
) =>
  new MapLibreMap({
    style: MAP_STYLE_URL,
    transformStyle: (_previous, next) => adjustStyle(next),
    ...options,
    container,
    attributionControl: { compact: compactAttribution },
  });
