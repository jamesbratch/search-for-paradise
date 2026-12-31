// Where a trip's numbered pins go on a small map: every one in sight, none on another.

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };
type LatLng = { lat: number; lng: number };

/**
 * The points with those nearer than `gap` pushed apart, a little at a time and evenly, so
 * that they stay around where they belong. With `bounds`, never past them.
 */
export function spread(points: Point[], gap: number, bounds?: Box): Point[] {
  const spots = points.map(({ x, y }) => ({ x, y }));
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  for (let round = 0, moved = true; moved && round < 80; round++) {
    moved = false;
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i], spots[j]];
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance >= gap - 0.5) continue;
        moved = true;
        // In the same spot there is no direction to keep: each pair gets its own.
        const angle = distance < 0.01 ? i + j : Math.atan2(b.y - a.y, b.x - a.x);
        const step = (gap - distance) / 2;
        for (const [spot, sign] of [[a, -1], [b, 1]] as const) {
          spot.x += sign * step * Math.cos(angle);
          spot.y += sign * step * Math.sin(angle);
          if (!bounds) continue;
          spot.x = clamp(spot.x, bounds.left, bounds.right);
          spot.y = clamp(spot.y, bounds.top, bounds.bottom);
        }
      }
    }
  }
  return spots;
}

/** Web Mercator, as MapLibre draws it: the world is 512 px wide at zoom 0. */
const TILE = 512;
const toWorld = ({ lat, lng }: LatLng): Point => ({
  x: (lng + 180) / 360,
  y: (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2,
});
const fromWorld = ({ x, y }: Point): [number, number] => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];

const boxOf = (points: Point[]): Box => ({
  left: Math.min(...points.map((p) => p.x)),
  right: Math.max(...points.map((p) => p.x)),
  top: Math.min(...points.map((p) => p.y)),
  bottom: Math.max(...points.map((p) => p.y)),
});

/** Whether a round pin touches a box. */
export const touches = ({ x, y }: Point, radius: number, box: Box) =>
  Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom)) < radius;

/** From the middle outwards, as shares of the free room each way. */
const SHIFTS = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1]
  .flatMap((x, _, all) => all.map((y) => ({ x, y })))
  .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));

const ZOOM_STEP = 0.2;
const MAX_STEPS = 20;

export type Fit = { center: [number, number]; zoom: number; pins: Point[] };

/**
 * The closest view with every pin, once spread, wholly inside the `inset` edges and clear
 * of the `obstacles` (labels and buttons over the map). When there are too many to fit,
 * as near as it gets: inside the edges, but perhaps under an obstacle or each other.
 */
export function fitStops(
  stops: LatLng[],
  { width, height, inset, obstacles = [], radius, gap, maxZoom }: {
    width: number;
    height: number;
    inset: Box;
    obstacles?: Box[];
    /** Of one pin. */
    radius: number;
    /** Between the middles of two pins. */
    gap: number;
    maxZoom: number;
  },
): Fit {
  const world = stops.map(toWorld);
  const all = boxOf(world);
  const middle = { x: (all.left + all.right) / 2, y: (all.top + all.bottom) / 2 };
  const room: Box = { left: inset.left + radius, top: inset.top + radius, right: width - inset.right - radius, bottom: height - inset.bottom - radius };
  const roomWidth = Math.max(room.right - room.left, 1);
  const roomHeight = Math.max(room.bottom - room.top, 1);
  const centre = { x: (room.left + room.right) / 2, y: (room.top + room.bottom) / 2 };
  const start = Math.min(maxZoom, Math.log2(roomWidth / TILE / (all.right - all.left)), Math.log2(roomHeight / TILE / (all.bottom - all.top)));

  /** Pixels from the middle of the stops. */
  const at = (zoom: number) => world.map((p) => ({ x: (p.x - middle.x) * TILE * 2 ** zoom, y: (p.y - middle.y) * TILE * 2 ** zoom }));
  /** The view that has the middle of the stops at `spot`. */
  const view = (zoom: number, spot: Point): Omit<Fit, "pins"> => ({
    zoom,
    center: fromWorld({ x: middle.x + (width / 2 - spot.x) / (TILE * 2 ** zoom), y: middle.y + (height / 2 - spot.y) / (TILE * 2 ** zoom) }),
  });
  const moved = (points: Point[], by: Point) => points.map((p) => ({ x: p.x + by.x, y: p.y + by.y }));

  const mayFit = stops.length * gap * gap * 0.8 <= (roomWidth + gap) * (roomHeight + gap);
  for (let step = 0; mayFit && step < MAX_STEPS; step++) {
    const zoom = start - step * ZOOM_STEP;
    const pins = spread(at(zoom), gap);
    const box = boxOf(pins);
    const free = { x: (roomWidth - (box.right - box.left)) / 2, y: (roomHeight - (box.bottom - box.top)) / 2 };
    if (free.x < -0.5 || free.y < -0.5) continue;
    for (const shift of SHIFTS) {
      const spot = {
        x: centre.x - (box.left + box.right) / 2 + shift.x * free.x,
        y: centre.y - (box.top + box.bottom) / 2 + shift.y * free.y,
      };
      const placed = moved(pins, spot);
      if (!placed.some((pin) => obstacles.some((o) => touches(pin, radius, o)))) return { ...view(zoom, spot), pins: placed };
    }
  }
  return { ...view(start, centre), pins: spread(moved(at(start), centre), gap, room) };
}

/** A name below its pin, 14px bold: about this wide. */
const nameBox = ({ x, y }: Point, name: string): Box => {
  const half = (name.length * 8 + 16) / 2;
  return { left: x - half, right: x + half, top: y + 20, bottom: y + 46 };
};

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

type Named = { spot: Point; name: string };

/**
 * Pins beside the trip's own (`stops`, with the names now showing, or null): "hidden" without
 * room beside another pin or under a stop's name, "named" with room for the name too. The
 * first go first.
 */
export function placeExtraPins(
  /** `box`: where the name is, if not below its pin. */
  stops: { spot: Point; name: string | null; box?: Box }[],
  extra: Named[],
  { radius, gap }: { radius: number; gap: number },
): ("hidden" | "pin" | "named")[] {
  const names = stops.flatMap(({ spot, name, box }) => (name === null ? [] : [box ?? nameBox(spot, name)]));
  const pins = stops.map((s) => s.spot);
  const shown = extra.map(({ spot }) => {
    if (pins.some((p) => Math.hypot(p.x - spot.x, p.y - spot.y) < gap) || names.some((box) => touches(spot, radius, box))) return false;
    pins.push(spot);
    return true;
  });
  return extra.map(({ spot, name }, i) => {
    if (!shown[i]) return "hidden";
    const box = nameBox(spot, name);
    if (names.some((other) => overlap(other, box)) || pins.some((p) => p !== spot && touches(p, radius, box))) return "pin";
    names.push(box);
    return "named";
  });
}

/** Which names have room: none may cover a number, or another name. The first stops go first. */
export function namesThatFit(pins: Point[], names: string[], pinRadius: number): boolean[] {
  const taken: Box[] = [];
  return pins.map((pin, i) => {
    const box = nameBox(pin, names[i]);
    if (pins.some((other, j) => j !== i && touches(other, pinRadius, box))) return false;
    if (taken.some((t) => overlap(t, box))) return false;
    taken.push(box);
    return true;
  });
}

type Size = { width: number; height: number };
const MAX_TRIES = 20_000;

/** Round a pin, the best first: below, above, beside, then below or above but to one side. */
function namePlaces({ x, y }: Point, { width, height }: Size, radius: number): Box[] {
  const gap = 2;
  const middle = x - width / 2;
  const below = y + radius + gap;
  const above = y - radius - gap - height;
  return [
    [middle, below], [middle, above], [x + radius + gap, y - height / 2], [x - radius - gap - width, y - height / 2],
    [x - radius, below], [x + radius - width, below], [x - radius, above], [x + radius - width, above],
  ].map(([left, top]) => ({ left, top, right: left + width, bottom: top + height }));
}

/**
 * Where each pin's name goes so that as many as can be are shown: inside `bounds`, off the
 * `obstacles`, the other pins and each other. Null without room.
 */
export function placeNames(pins: Point[], sizes: Size[], { radius, bounds, obstacles = [] }: { radius: number; bounds: Box; obstacles?: Box[] }): (Box | null)[] {
  const choices = pins.map((pin, i) =>
    namePlaces(pin, sizes[i], radius).filter(
      (box) =>
        box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom &&
        !obstacles.some((o) => overlap(o, box)) &&
        !pins.some((other, j) => j !== i && touches(other, radius, box)),
    ),
  );
  let best: (Box | null)[] = pins.map(() => null);
  let most = 0;
  let tries = 0;
  const possible = choices.filter((c) => c.length).length;
  const chosen: (Box | null)[] = [];
  (function place(i: number, shown: number) {
    if (most === possible || shown + pins.length - i <= most || tries++ > MAX_TRIES) return;
    if (i === pins.length) {
      most = shown;
      best = [...chosen];
      return;
    }
    for (const box of choices[i]) {
      if (chosen.slice(0, i).some((other) => other && overlap(other, box))) continue;
      chosen[i] = box;
      place(i + 1, shown + 1);
    }
    chosen[i] = null;
    place(i + 1, shown);
  })(0, 0);
  return best;
}
