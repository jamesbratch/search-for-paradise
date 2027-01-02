// The route panel under the map on phones: how far up it comes.

/** From the tallest panel down. */
export const SNAPS = ["full", "half", "collapsed"] as const;
export type Snap = (typeof SNAPS)[number];

/** What is left of the map above a full panel. */
export const MAP_STRIP = 120;

/** The panel's height; collapsed, only its header shows. svh: it stays as it is while Safari's toolbar comes and goes. */
export const SHEET_HEIGHT: Record<Snap, string> = {
  full: `max(50svh, calc(100% - ${MAP_STRIP}px))`,
  half: "50svh",
  collapsed: "auto",
};

/** `room` is what the map and the panel share. */
export const sheetHeights = ({ viewport, room, header }: { viewport: number; room: number; header: number }): Record<Snap, number> => ({
  full: Math.max(viewport * 0.5, room - MAP_STRIP),
  half: viewport * 0.5,
  collapsed: header,
});

/** How far a flick carries on, in ms at its last speed. */
const FLICK_MS = 150;

/** Where a panel let go at `height` settles. `speed` is in px a ms, upwards positive. */
export function snapFor(height: number, speed: number, heights: Record<Snap, number>): Snap {
  const end = height + speed * FLICK_MS;
  return SNAPS.toSorted((a, b) => Math.abs(heights[a] - end) - Math.abs(heights[b] - end))[0];
}

/** A tap on the handle: between half and full. */
export const tapSnap = (snap: Snap): Snap => (snap === "half" ? "full" : "half");

/** The next one, for the arrow keys. */
export const stepSnap = (snap: Snap, by: 1 | -1): Snap => SNAPS[Math.min(Math.max(SNAPS.indexOf(snap) + by, 0), SNAPS.length - 1)];

/**
 * Whether a finger's first move on the list (down and right are positive) moves the panel
 * rather than the list: only from the list's top, down, or up while there is more to show.
 */
export const pullsSheet = ({ snap, scrollTop, dx, dy }: { snap: Snap; scrollTop: number; dx: number; dy: number }) =>
  scrollTop <= 0 && Math.abs(dy) > Math.abs(dx) && (dy > 0 || snap === "half");
