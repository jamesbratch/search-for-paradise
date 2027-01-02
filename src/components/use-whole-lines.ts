"use client";

import { type RefObject, useEffect } from "react";
import { type Line, moveToWholeLines } from "@/lib/whole-lines";

/** Without a scroll event for this long, the list has stopped. */
const STILL_MS = 140;

/** The lines of text, the buttons and the labels with a ground of their own in sight. */
function linesIn(list: HTMLElement): Line[] {
  const { top, bottom } = list.getBoundingClientRect();
  const near = (r: DOMRect) => r.width > 1 && r.bottom > top - 60 && r.top < bottom;
  const seen = (e: Element) => e.checkVisibility?.() !== false && !e.closest(".sr-only");
  const lines = [...list.querySelectorAll("button, .rounded-full")].filter(seen).map((b) => b.getBoundingClientRect()).filter(near);
  const text = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (text.nextNode()) {
    const node = text.currentNode;
    if (!node.textContent!.trim() || !near(node.parentElement!.getBoundingClientRect()) || !seen(node.parentElement!)) continue;
    range.selectNodeContents(node);
    lines.push(...[...range.getClientRects()].filter(near));
  }
  return lines;
}

/** On phones, a list that has stopped with half a line showing under the heading above it moves on to a whole one. */
export function useWholeLines(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let held = false;
    /** Once for each scroll of the reader's, so that it can never go to and fro. */
    let done = false;

    const settle = () => {
      if (held || done || list.scrollTop <= 0 || window.matchMedia("(min-width: 768px)").matches) return;
      const room = { up: list.scrollTop, down: list.scrollHeight - list.clientHeight - list.scrollTop };
      const move = moveToWholeLines(linesIn(list), list.getBoundingClientRect().top, room);
      if (!move) return;
      done = true;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      list.scrollBy({ top: move, behavior: still ? "auto" : "smooth" });
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        settle();
        // Its own move ends with a scroll event too, after which the next one is the reader's.
        if (done) timer = setTimeout(() => (done = false), 600);
      }, STILL_MS);
    };
    const onScroll = () => {
      if (!done) wait();
    };
    const hold = () => {
      held = true;
      done = false;
    };
    const release = () => {
      held = false;
      wait();
    };
    const passive = { passive: true };
    list.addEventListener("scroll", onScroll, passive);
    list.addEventListener("touchstart", hold, passive);
    list.addEventListener("touchend", release, passive);
    list.addEventListener("touchcancel", release, passive);
    return () => {
      clearTimeout(timer);
      list.removeEventListener("scroll", onScroll);
      list.removeEventListener("touchstart", hold);
      list.removeEventListener("touchend", release);
      list.removeEventListener("touchcancel", release);
    };
  }, [ref]);
}
