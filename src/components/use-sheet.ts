"use client";

import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SHEET_HEIGHT, sheetHeights, type Snap, snapFor, stepSnap, tapSnap } from "@/lib/map-sheet";

/** A finger that moves less than this is a tap. */
const TAP_PX = 6;
const SETTLE_MS = 200;
/** The map refits once the panel has stopped, not at every step of the way. */
const REPORT_MS = 80;

/**
 * The route panel on phones: dragged by its handle to one of three heights. Reports the
 * height left for the map above it, 0 on wider screens, where it stands beside the map.
 */
export function useSheet({
  snap,
  onSnap,
  onMapHeightChange,
}: {
  snap: Snap;
  onSnap: (snap: Snap) => void;
  onMapHeightChange: (height: number) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  /** What still shows at "large", with the handle. */
  const header = useRef<HTMLElement>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; from: number; height: number; time: number; speed: number; moved: boolean } | null>(null);
  const wasDragged = useRef(false);
  /** The height on screen before a change of snap, to move on from. */
  const last = useRef<number | null>(null);

  const report = useCallback(() => {
    if (!panel.current || drag.current) return;
    const beside = window.matchMedia("(min-width: 768px)").matches;
    onMapHeightChange(beside ? 0 : panel.current.parentElement!.offsetHeight - panel.current.offsetHeight);
  }, [onMapHeightChange]);

  useEffect(() => {
    if (!panel.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      if (first) report();
      else timer = setTimeout(report, REPORT_MS);
      first = false;
    });
    observer.observe(panel.current);
    // Safari's toolbar coming or going, and turning the phone, change the map's height only.
    observer.observe(panel.current.parentElement!);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [report]);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = null;
    const element = panel.current;
    if (from === null || dragHeight !== null || !element) return;
    const to = element.offsetHeight;
    if (from === to || window.matchMedia("(min-width: 768px), (prefers-reduced-motion: reduce)").matches) return report();
    const settling = element.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: SETTLE_MS, easing: "ease-out" });
    settling.onfinish = report;
  }, [snap, dragHeight, report]);

  function settle(next: Snap) {
    last.current = panel.current?.offsetHeight ?? null;
    drag.current = null;
    setDragHeight(null);
    onSnap(next);
  }

  /** Where the handle's top edge and the header end, whatever the height. */
  const heights = () => {
    const box = panel.current!.getBoundingClientRect();
    return sheetHeights(window.innerHeight, header.current!.getBoundingClientRect().bottom - box.top);
  };

  function end() {
    const { current } = drag;
    if (!current) return;
    if (!current.moved) return void (drag.current = null);
    wasDragged.current = true;
    settle(snapFor(current.height, current.speed, heights()));
  }

  return {
    panel,
    header,
    /** Only below 768px: the class using it is max-md. */
    height: dragHeight === null ? SHEET_HEIGHT[snap] : `${dragHeight}px`,
    /** The list and buttons: gone at "large", but there while the panel is pulled up. */
    showsBody: snap !== "large" || dragHeight !== null,
    toggle: () => settle(tapSnap(snap)),
    handle: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const height = panel.current!.offsetHeight;
        wasDragged.current = false;
        drag.current = { y: event.clientY, from: height, height, time: event.timeStamp, speed: 0, moved: false };
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const { current } = drag;
        if (!current || (!current.moved && Math.abs(event.clientY - current.y) < TAP_PX)) return;
        const { small, large } = heights();
        const height = Math.min(Math.max(current.from + current.y - event.clientY, large), small);
        const ms = Math.max(event.timeStamp - current.time, 1);
        Object.assign(current, { height, moved: true, time: event.timeStamp, speed: (height - current.height) / ms });
        setDragHeight(height);
      },
      onPointerUp: end,
      onPointerCancel: end,
      onClick() {
        // The click that ends a drag is not a tap.
        if (!wasDragged.current) settle(tapSnap(snap));
        wasDragged.current = false;
      },
      onKeyDown(event: KeyboardEvent) {
        const by = { ArrowUp: -1, ArrowDown: 1 }[event.key] as 1 | -1 | undefined;
        if (!by) return;
        event.preventDefault();
        settle(stepSnap(snap, by));
      },
    },
  };
}
