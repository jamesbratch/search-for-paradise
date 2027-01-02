// The route panel under the map on phones: how far up it comes.

/** Named by the map that is left: the panel is tallest at "small". */
export const SNAPS = ["small", "half", "large"] as const;
export type Snap = (typeof SNAPS)[number];

/** The panel's height; at "large" only its header shows. svh: it stays as it is while Safari's toolbar comes and goes. */
export const SHEET_HEIGHT: Record<Snap, string> = { small: "70svh", half: "50svh", large: "auto" };

export const sheetHeights = (viewport: number, header: number): Record<Snap, number> => ({
  small: viewport * 0.7,
  half: viewport * 0.5,
  large: header,
});

/** How far a flick carries on, in ms at its last speed. */
const FLICK_MS = 150;

/** Where a panel let go at `height` settles. `speed` is in px a ms, upwards positive. */
export function snapFor(height: number, speed: number, heights: Record<Snap, number>): Snap {
  const end = height + speed * FLICK_MS;
  return SNAPS.toSorted((a, b) => Math.abs(heights[a] - end) - Math.abs(heights[b] - end))[0];
}

/** A tap on the handle: between half and large. */
export const tapSnap = (snap: Snap): Snap => (snap === "large" ? "half" : "large");

/** The next one, for the arrow keys. */
export const stepSnap = (snap: Snap, by: 1 | -1): Snap => SNAPS[Math.min(Math.max(SNAPS.indexOf(snap) + by, 0), SNAPS.length - 1)];
