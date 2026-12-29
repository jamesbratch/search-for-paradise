"use client";

import { useEffect } from "react";
import { count } from "@/lib/counts/client";
import { partnerClick } from "@/lib/counts/events";

/**
 * Counts links followed to a partner, by partner only. It only listens: the links are not
 * wrapped, changed or held up. With TWELVE_GO_FORM on, "Search this leg
 * on 12Go" is a button, counted in TwelveGoSearch; nothing is counted in 12Go's own form.
 */
export function CountClicks() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      // "auxclick" is any other button: only the middle one opens a link.
      if (event.type === "auxclick" && event.button !== 1) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      const click = link && partnerClick(link.href, link.dataset.linkSource);
      if (click) count(click);
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, []);
  return null;
}
