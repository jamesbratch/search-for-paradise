import { describe, expect, it } from "vitest";
import { moveToWholeLines } from "./whole-lines";

const ROOM = { up: 500, down: 500 };
const line = (top: number, height = 20) => ({ top, bottom: top + height });

describe("moveToWholeLines", () => {
  it("leaves whole lines alone", () => {
    expect(moveToWholeLines([line(70), line(104), line(130)], 100, ROOM)).toBe(0);
  });

  it("goes the shorter way: on past a line nearly gone, back to one nearly whole", () => {
    expect(moveToWholeLines([line(85)], 100, ROOM)).toBe(5);
    expect(moveToWholeLines([line(95)], 100, ROOM)).toBe(-9);
  });

  it("clears every line of a row, whatever their heights", () => {
    const row = [line(82, 20), line(70, 44)];
    const move = moveToWholeLines(row, 100, ROOM);
    expect(move).toBe(14);
    expect(moveToWholeLines(row.map((l) => ({ top: l.top - move, bottom: l.bottom - move })), 100, ROOM)).toBe(0);
  });

  it("goes the other way at the end of the list", () => {
    expect(moveToWholeLines([line(85)], 100, { up: 500, down: 2 })).toBe(-19);
  });

  it("ignores what is taller than a line, and never goes far", () => {
    expect(moveToWholeLines([line(0, 400)], 100, ROOM)).toBe(0);
    expect(moveToWholeLines(Array.from({ length: 40 }, (_, i) => line(i * 10)), 200, ROOM)).toBe(0);
  });
});
