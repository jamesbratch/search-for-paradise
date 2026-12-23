"use client";

// DEV ONLY (used by /dev/map-styles). The three variants side by side on desktop,
// one per screen to swipe through on phones.

import type { StyleSpecification } from "maplibre-gl";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PreviewLeg, PreviewStop } from "./route";
import { contrastChecks, LIBERTY_STYLE_URL, VARIANTS } from "./style";

const PreviewMap = dynamic(() => import("./PreviewMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-slate-600">Loading map…</p>,
});

const noSubscription = () => () => {};

export function MapStylePreview({ stops, legs }: { stops: PreviewStop[]; legs: PreviewLeg[] }) {
  const [liberty, setLiberty] = useState<StyleSpecification | null>(null);
  const [failed, setFailed] = useState(false);
  /** "?variant=a" shows only A, full width: for screenshots of one map. */
  const only = useSyncExternalStore(
    noSubscription,
    () => new URLSearchParams(window.location.search).get("variant")?.toLowerCase() ?? null,
    // The server renders all three; the browser narrows it down after hydration.
    () => null,
  );
  const panels = useRef<(HTMLElement | null)[]>([]);
  const shown = only ? VARIANTS.filter((v) => v.letter.toLowerCase() === only) : VARIANTS;

  useEffect(() => {
    // One copy of OpenFreeMap's style for all three maps.
    fetch(LIBERTY_STYLE_URL)
      .then((r) => (r.ok ? (r.json() as Promise<StyleSpecification>) : Promise.reject(new Error(String(r.status)))))
      .then(setLiberty)
      .catch(() => setFailed(true));
  }, []);

  return (
    <main className="flex h-dvh flex-col bg-slate-100">
      <header className="shrink-0 px-4 pt-3 pb-2">
        <h1 className="text-lg font-semibold">Map styles (dev preview)</h1>
        <p className="text-sm text-slate-700">
          {stops.map((s) => `${s.name} ${s.nights}`).join(" → ")} nights · OpenFreeMap liberty, adjusted
        </p>
        <nav aria-label="Variants" className={`mt-1 flex gap-2 md:hidden ${shown.length === 1 ? "hidden" : ""}`}>
          {VARIANTS.map((variant, i) => (
            <button
              key={variant.id}
              type="button"
              onClick={() => panels.current[i]?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" })}
              className="h-11 cursor-pointer rounded-full border border-slate-400 bg-white px-4 text-sm font-medium"
            >
              {variant.letter} {variant.name}
            </button>
          ))}
        </nav>
      </header>
      {failed && <p className="px-4 text-red-800">Couldn’t load OpenFreeMap’s style.</p>}
      <div className={`flex min-h-0 flex-1 snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-4 md:grid md:overflow-visible ${shown.length === 1 ? "md:grid-cols-1" : "md:grid-cols-3"}`}>
        {shown.map((variant, i) => {
          const lowest = Math.min(...contrastChecks(variant).map((c) => c.ratio));
          return (
            <section
              key={variant.id}
              ref={(element) => {
                panels.current[i] = element;
              }}
              aria-label={`${variant.letter}: ${variant.name}`}
              className="flex w-full shrink-0 snap-start flex-col overflow-hidden rounded-xl bg-white shadow md:w-auto"
            >
              <h2 className="flex items-baseline justify-between px-3 py-2 font-semibold">
                <span>
                  {variant.letter} · {variant.name}
                </span>
                <span className="text-xs font-normal text-slate-600">lowest contrast {lowest.toFixed(1)}:1</span>
              </h2>
              <div className="relative min-h-0 flex-1">
                {liberty && <PreviewMap variant={variant} liberty={liberty} stops={stops} legs={legs} />}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
