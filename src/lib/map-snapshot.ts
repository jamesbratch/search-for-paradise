// Browser only: still pictures of the map, for the trip previews. One hidden map takes them
// all, one after another, and goes once there are no more to take.

import type { Map as MapLibreMap } from "maplibre-gl";
import { createMap } from "./create-map";
import { SKETCH } from "./route-sketch";

export type MapView = { center: [number, number]; zoom: number };

/** Sharp on a phone, and when a wider card stretches it. */
const PIXEL_RATIO = 3;
/** A slow connection: the drawing stays without the map behind it. */
const TIMEOUT_MS = 20_000;
/** The map waits this long for another picture. */
const IDLE_MS = 3_000;

/** Object URLs by view, kept while the page is open. */
const taken = new Map<string, string>();
let live: { map: MapLibreMap; box: HTMLElement } | null = null;
let closing: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

function close() {
  live?.map.remove();
  live?.box.remove();
  live = null;
}

function open(view: MapView) {
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.inert = true;
  box.dataset.snapshotMap = "";
  Object.assign(box.style, { position: "fixed", left: "-9999px", top: "0", width: `${SKETCH.width}px`, height: `${SKETCH.height}px` });
  document.body.append(box);
  try {
    const map = createMap(box, { ...view, interactive: false, fadeDuration: 0, pixelRatio: PIXEL_RATIO, canvasContextAttributes: { preserveDrawingBuffer: true } });
    return { map, box };
  } catch (error) {
    // No WebGL.
    box.remove();
    throw error;
  }
}

async function take(view: MapView): Promise<string | null> {
  clearTimeout(closing);
  try {
    if (live) live.map.jumpTo(view);
    else live = open(view);
    const { map } = live;
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("slow map")), TIMEOUT_MS);
      map.once("idle", () => {
        clearTimeout(timer);
        map.getCanvas().toBlob(resolve, "image/jpeg", 0.85);
      });
      map.triggerRepaint();
    });
    return blob && URL.createObjectURL(blob);
  } catch {
    close();
    return null;
  } finally {
    closing = setTimeout(close, IDLE_MS);
  }
}

/** The map alone, SKETCH-sized, as an image address; null when it can't be had, or once `signal` aborts before its turn. */
export function mapSnapshot(view: MapView, signal: AbortSignal): Promise<string | null> {
  const key = JSON.stringify(view);
  const turn = queue.then(async () => {
    const kept = taken.get(key);
    if (kept || signal.aborted) return kept ?? null;
    const url = await take(view);
    if (url) taken.set(key, url);
    return url;
  });
  queue = turn;
  return turn;
}
