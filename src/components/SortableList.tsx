"use client";

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CSSProperties, ReactNode } from "react";
import {
  DRAG_INSTRUCTIONS,
  dragAnnouncements,
  dropIndex,
  insideList,
  type Named,
  onlyUpAndDown,
} from "@/lib/drag-reorder";

const MODIFIERS = [onlyUpAndDown, insideList];

/**
 * Stops that can be dragged into a new order, by their grip handle only, with a
 * finger, a mouse or the keyboard. Put the list element (<ol>) inside.
 */
export function SortableList({
  id,
  items,
  onMove,
  children,
}: {
  /** Fixed, so the server and the browser give the same ids for screen readers. */
  id: string;
  items: Named[];
  onMove: (id: string, toIndex: number) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    // A few pixels before a drag starts, so a tap on the handle does nothing.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const to = dropIndex(items, event);
    if (to !== null) onMove(String(event.active.id), to);
  }

  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={MODIFIERS}
      onDragEnd={handleDragEnd}
      accessibility={{
        announcements: dragAnnouncements(items),
        screenReaderInstructions: { draggable: DRAG_INSTRUCTIONS },
      }}
    >
      <SortableContext
        items={items.map((item) => item.id)}
        strategy={verticalListSortingStrategy}
      >
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** For one card in a SortableList: its element, its style and its grip handle. */
export function useSortableRow(id: string, name: string) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Reorder ${name}`}
      // touch-none: a drag on the handle moves the card, never the page.
      className="grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-full text-xl leading-none font-bold tracking-[-0.25em] text-slate-600 select-none hover:bg-slate-100 active:cursor-grabbing"
    >
      <span aria-hidden="true">⋮⋮</span>
    </button>
  );

  return { setNodeRef, style, handle, isDragging };
}

/** The classes for a card while it's being dragged: lifted above the others. */
export const DRAGGING = "relative z-10 rounded-lg bg-white shadow-lg";
