// A list that stops scrolling with a line half under the heading above it: how far to move on.

export type Line = { top: number; bottom: number };

/** Kept clear between the heading and the first line. */
const GAP = 4;
/** Taller things, such as a form, are read by scrolling through them. */
const MAX_HEIGHT = 60;
/** Further than this would feel like the page moving by itself. */
const MAX_MOVE = 48;

/** How far to scroll (down is positive) so that no line lies across `edge`: the shorter way, or 0 when there is none. */
export function moveToWholeLines(lines: Line[], edge: number, room: { up: number; down: number }): number {
  const low = lines.filter(({ top, bottom }) => bottom - top <= MAX_HEIGHT);
  const find = (way: 1 | -1, most: number) => {
    let move = 0;
    while (Math.abs(move) <= most) {
      const across = low.filter(({ top, bottom }) => top - move < edge + GAP - 0.5 && bottom - move > edge + 0.5);
      if (!across.length) return move;
      // Past the last of them, or back to the first.
      move = way === 1 ? Math.max(...across.map((l) => l.bottom)) - edge : Math.min(...across.map((l) => l.top)) - edge - GAP;
    }
    return null;
  };
  const down = find(1, Math.min(MAX_MOVE, room.down));
  const up = find(-1, Math.min(MAX_MOVE, room.up));
  if (down === null || up === null) return down ?? up ?? 0;
  return down <= -up ? down : up;
}
