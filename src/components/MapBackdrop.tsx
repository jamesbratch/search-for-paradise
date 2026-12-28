"use client";

import { useEffect, useRef, useState } from "react";

/** The map behind a RoutePreview, as a still picture with its credit. Nothing is loaded before it scrolls into view. */
export function MapBackdrop({ lng, lat, zoom }: { lng: number; lat: number; zoom: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [picture, setPicture] = useState<string | null>(null);

  useEffect(() => {
    const gone = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      import("@/lib/map-snapshot")
        .then(({ mapSnapshot }) => mapSnapshot({ center: [lng, lat], zoom }, gone.signal))
        // Without the map, the drawing still says it all.
        .catch(() => null)
        .then((url) => !gone.signal.aborted && setPicture(url));
    });
    observer.observe(box.current!);
    return () => {
      gone.abort();
      observer.disconnect();
    };
  }, [lng, lat, zoom]);

  return (
    <div ref={box} className="absolute inset-0">
      {picture && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture} alt="" draggable={false} className="size-full" />
          <p className="absolute right-0 bottom-0 bg-white/70 px-1 text-[9px] leading-3.5 text-slate-800">OpenFreeMap © OpenMapTiles Data from OpenStreetMap</p>
        </>
      )}
    </div>
  );
}
