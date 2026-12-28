"use client";

import { useCallback, useEffect, useState } from "react";

export type FullScreen = { isOpen: boolean; open: () => void; close: () => void };

/**
 * A view over the whole page that the phone's back gesture closes: opening it adds a
 * step to the history, with the same address, and going back takes it away.
 */
export function useFullScreen(): FullScreen {
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback(() => {
    window.history.pushState(null, "", window.location.href);
    setIsOpen(true);
  }, []);
  const close = useCallback(() => window.history.back(), []);

  useEffect(() => {
    if (!isOpen) return;
    const onBack = () => setIsOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("popstate", onBack);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onBack);
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, close]);

  return { isOpen, open, close };
}
