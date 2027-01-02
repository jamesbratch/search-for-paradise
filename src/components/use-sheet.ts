"use client";

import { type KeyboardEvent, type MouseEvent, type PointerEvent, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { pullsSheet, SHEET_HEIGHT, sheetHeights, type Snap, snapFor, stepSnap, tapSnap } from "@/lib/map-sheet";

/** A finger that moves less than this is a tap. */
const TAP_PX = 6;
/** Quick off the mark and soft at the end, as iOS moves its own sheets. */
const SETTLE = { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
/** A finger held still this long before it lets go isn't flicking. */
const HELD_MS = 80;
/** The map refits once the panel has stopped, not at every step of the way. */
const REPORT_MS = 80;

const isBeside = () => window.matchMedia("(min-width: 768px)").matches;

/**
 * The route panel on phones: dragged to one of three heights by its handle or header, or by
 * its list from the top. Reports the height left for the map above it, 0 on wider screens,
 * where it stands beside the map.
 *
 * The height is the panel's --sheet, set here and not by React, so that a finger's every
 * move doesn't draw the whole itinerary again.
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
  /** What still shows when collapsed, with the handle. */
  const header = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  /** The list and the buttons: gone when collapsed, but there on the way. */
  const [showsBody, setShowsBody] = useState(true);
  const drag = useRef<{ y: number; from: number; height: number; time: number; speed: number; moved: boolean } | null>(null);
  const settling = useRef<Animation | null>(null);
  const wasDragged = useRef(false);

  const report = useCallback(() => {
    if (!panel.current || drag.current?.moved || settling.current) return;
    onMapHeightChange(isBeside() ? 0 : panel.current.parentElement!.offsetHeight - panel.current.offsetHeight);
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

  const setHeight = (height: string) => panel.current!.style.setProperty("--sheet", height);

  const heights = () => {
    const box = panel.current!.getBoundingClientRect();
    return sheetHeights({
      viewport: window.innerHeight,
      room: panel.current!.parentElement!.offsetHeight,
      header: header.current!.getBoundingClientRect().bottom - box.top,
    });
  };

  function stopSettling() {
    settling.current?.cancel();
    settling.current = null;
  }

  /** Moves on from wherever the panel is, which may be half way. */
  function settle(next: Snap) {
    const element = panel.current!;
    const from = element.offsetHeight;
    stopSettling();
    drag.current = null;
    if (next !== snap) onSnap(next);
    const rest = () => {
      settling.current = null;
      setHeight(SHEET_HEIGHT[next]);
      setShowsBody(next !== "collapsed");
      report();
    };
    // "auto" would be the whole list's height while that still shows.
    setHeight(next === "collapsed" ? `${heights().collapsed}px` : SHEET_HEIGHT[next]);
    const to = element.offsetHeight;
    if (Math.abs(from - to) < 1 || isBeside() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return rest();
    setShowsBody(true);
    settling.current = element.animate([{ height: `${from}px` }, { height: `${to}px` }], SETTLE);
    settling.current.onfinish = rest;
  }

  function grab(y: number, time: number) {
    // Caught on its way, it stays under the finger.
    settling.current?.pause();
    const height = panel.current!.offsetHeight;
    wasDragged.current = false;
    drag.current = { y, from: height, height, time, speed: 0, moved: false };
  }

  function pull(y: number, time: number) {
    const { current } = drag;
    if (!current) return;
    if (!current.moved) {
      if (Math.abs(y - current.y) < TAP_PX) return;
      // From here, so that it doesn't start with a jump.
      Object.assign(current, { moved: true, y, time });
      wasDragged.current = true;
      setHeight(`${current.from}px`);
      stopSettling();
      setShowsBody(true);
      return;
    }
    const { full, collapsed } = heights();
    const height = Math.min(Math.max(current.from + current.y - y, collapsed), full);
    const speed = (height - current.height) / Math.max(time - current.time, 1);
    Object.assign(current, { height, time, speed: (speed + current.speed) / 2 });
    setHeight(`${height}px`);
  }

  function letGo(time: number) {
    const { current } = drag;
    if (!current) return;
    if (!current.moved) {
      drag.current = null;
      settling.current?.play();
      return;
    }
    settle(snapFor(current.height, time - current.time > HELD_MS ? 0 : current.speed, heights()));
  }

  // The list: a finger there scrolls it, unless its first move is for the panel.
  const touch = useRef<{ x: number; y: number; pulls: boolean | null } | null>(null);
  const onTouchStart = useEffectEvent((event: TouchEvent) => {
    const { clientX: x, clientY: y } = event.touches[0];
    // The grips that reorder the stops have a drag of their own.
    const own = (event.target as Element).closest(".touch-none, input, select, iframe");
    touch.current = event.touches.length > 1 || own || isBeside() ? null : { x, y, pulls: null };
    if (event.touches.length > 1) letGo(event.timeStamp);
  });
  const onTouchMove = useEffectEvent((event: TouchEvent) => {
    const { current } = touch;
    if (!current || current.pulls === false) return;
    const { clientX: x, clientY: y } = event.touches[0];
    if (current.pulls === null) {
      const [dx, dy] = [x - current.x, y - current.y];
      if (!dx && !dy) return;
      current.pulls = event.cancelable && pullsSheet({ snap, scrollTop: list.current!.scrollTop, dx, dy });
      if (!current.pulls) return;
      grab(current.y, event.timeStamp);
    }
    // Or the list would scroll as well.
    if (event.cancelable) event.preventDefault();
    pull(y, event.timeStamp);
  });
  const onTouchEnd = useEffectEvent((event: TouchEvent) => {
    if (touch.current?.pulls) letGo(event.timeStamp);
    touch.current = null;
  });
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const controller = new AbortController();
    const { signal } = controller;
    element.addEventListener("touchstart", (e) => onTouchStart(e), { passive: true, signal });
    // Not passive, which React's own onTouchMove is.
    element.addEventListener("touchmove", (e) => onTouchMove(e), { passive: false, signal });
    element.addEventListener("touchend", (e) => onTouchEnd(e), { signal });
    element.addEventListener("touchcancel", (e) => onTouchEnd(e), { signal });
    return () => controller.abort();
  }, []);

  /** For the handle and the header. */
  const draggable = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0 || isBeside()) return;
      grab(event.clientY, event.timeStamp);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!drag.current) return;
      pull(event.clientY, event.timeStamp);
      // Only now: on a press, it would take the click from the link under it.
      if (drag.current.moved && !event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerUp: (event: PointerEvent) => letGo(event.timeStamp),
    onPointerCancel: (event: PointerEvent) => letGo(event.timeStamp),
    onClickCapture(event: MouseEvent) {
      // The click that ends a drag is not a tap.
      if (!wasDragged.current) return;
      wasDragged.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };

  return {
    panel,
    header,
    list,
    showsBody,
    showFull() {
      settle("full");
      // The button pressed is gone at full.
      grip.current?.focus({ preventScroll: true });
    },
    draggable,
    handle: {
      ...draggable,
      ref: grip,
      onClick: () => settle(tapSnap(snap)),
      onKeyDown(event: KeyboardEvent) {
        const by = { ArrowUp: -1, ArrowDown: 1 }[event.key] as 1 | -1 | undefined;
        if (!by) return;
        event.preventDefault();
        settle(stepSnap(snap, by));
      },
    },
  };
}
