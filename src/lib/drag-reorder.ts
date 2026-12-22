// Plain helpers for dragging stops into a new order: what a screen reader hears,
// and how far the dragged card may go. No DOM, so they're easy to test.
import type { Modifier } from "@dnd-kit/core";

export type Named = { id: string; name: string };
type Id = string | number;
type Drag = { active: { id: Id }; over: { id: Id } | null };

export const DRAG_INSTRUCTIONS =
  "To move a place, press Space or Enter on its handle, then use the up and down arrow keys. Press Space or Enter again to drop it, or Escape to cancel.";

/** "Moved Gili Trawangan to position 2 of 3" and the other drag announcements. */
export function dragAnnouncements(items: Named[]) {
  const total = items.length;
  const name = (id: Id) => items.find((item) => item.id === id)?.name ?? "Place";
  const position = (id: Id) => items.findIndex((item) => item.id === id) + 1;

  return {
    onDragStart: ({ active }: Pick<Drag, "active">) =>
      `Picked up ${name(active.id)}, position ${position(active.id)} of ${total}.`,
    // Silent over its own place, which comes straight after "Picked up".
    onDragOver: ({ active, over }: Drag) =>
      !over
        ? `${name(active.id)} is not over a position.`
        : over.id === active.id
          ? undefined
          : `${name(active.id)} is over position ${position(over.id)} of ${total}.`,
    onDragEnd: ({ active, over }: Drag) =>
      !over || over.id === active.id
        ? `${name(active.id)} stays at position ${position(active.id)} of ${total}.`
        : `Moved ${name(active.id)} to position ${position(over.id)} of ${total}.`,
    onDragCancel: ({ active }: Drag) =>
      `Cancelled. ${name(active.id)} stays at position ${position(active.id)} of ${total}.`,
  };
}

/** Where a dropped stop goes: the position of the one it was dropped on. */
export function dropIndex(items: Named[], { active, over }: Drag): number | null {
  if (!over || over.id === active.id) return null;
  const index = items.findIndex((item) => item.id === over.id);
  return index === -1 ? null : index;
}

/** Cards only move up and down: nothing to scroll sideways on a phone. */
export const onlyUpAndDown: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** The dragged card stays inside its list (the element around the cards). */
export const insideList: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return transform;
  const top = containerNodeRect.top - draggingNodeRect.top;
  const bottom = containerNodeRect.bottom - draggingNodeRect.bottom;
  return { ...transform, y: Math.min(Math.max(transform.y, top), bottom) };
};
