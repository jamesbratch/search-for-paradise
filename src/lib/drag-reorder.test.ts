import { describe, expect, it } from "vitest";
import { dragAnnouncements, dropIndex, insideList, onlyUpAndDown } from "./drag-reorder";

const items = [
  { id: "agoda-16842", name: "Lombok" },
  { id: "area-ubud", name: "Ubud" },
  { id: "area-gili-trawangan", name: "Gili Trawangan" },
];
const gili = { id: "area-gili-trawangan" };

describe("drag announcements", () => {
  const say = dragAnnouncements(items);

  it("says where a dropped stop went", () => {
    expect(say.onDragEnd({ active: gili, over: { id: "area-ubud" } })).toBe(
      "Moved Gili Trawangan to position 2 of 3.",
    );
    expect(say.onDragEnd({ active: gili, over: { id: "agoda-16842" } })).toBe(
      "Moved Gili Trawangan to position 1 of 3.",
    );
  });

  it("says when a stop stays where it was", () => {
    expect(say.onDragEnd({ active: gili, over: gili })).toBe(
      "Gili Trawangan stays at position 3 of 3.",
    );
    expect(say.onDragEnd({ active: gili, over: null })).toBe(
      "Gili Trawangan stays at position 3 of 3.",
    );
    expect(say.onDragCancel({ active: gili, over: { id: "area-ubud" } })).toBe(
      "Cancelled. Gili Trawangan stays at position 3 of 3.",
    );
  });

  it("says what was picked up and where it is while moving", () => {
    expect(say.onDragStart({ active: gili })).toBe(
      "Picked up Gili Trawangan, position 3 of 3.",
    );
    expect(say.onDragOver({ active: gili, over: { id: "area-ubud" } })).toBe(
      "Gili Trawangan is over position 2 of 3.",
    );
    expect(say.onDragOver({ active: gili, over: gili })).toBeUndefined();
  });
});

describe("dropIndex", () => {
  it("is the position of the stop it was dropped on", () => {
    expect(dropIndex(items, { active: gili, over: { id: "agoda-16842" } })).toBe(0);
    expect(dropIndex(items, { active: { id: "agoda-16842" }, over: gili })).toBe(2);
  });

  it("is null for a drop in place or outside the list", () => {
    expect(dropIndex(items, { active: gili, over: gili })).toBeNull();
    expect(dropIndex(items, { active: gili, over: null })).toBeNull();
    expect(dropIndex(items, { active: gili, over: { id: "nowhere" } })).toBeNull();
  });
});

describe("keeping the dragged card in its list", () => {
  const rect = (top: number, height: number) => ({
    top,
    bottom: top + height,
    height,
    left: 16,
    right: 359,
    width: 343,
  });
  const args = (y: number) => ({
    transform: { x: 40, y, scaleX: 1, scaleY: 1 },
    draggingNodeRect: rect(300, 100),
    containerNodeRect: rect(100, 400),
  }) as unknown as Parameters<typeof insideList>[0];

  it("never moves a card sideways", () => {
    expect(onlyUpAndDown(args(0)).x).toBe(0);
  });

  it("stops at the top and bottom of the list", () => {
    expect(insideList(args(-500)).y).toBe(-200);
    expect(insideList(args(500)).y).toBe(100);
    expect(insideList(args(-50)).y).toBe(-50);
  });
});
