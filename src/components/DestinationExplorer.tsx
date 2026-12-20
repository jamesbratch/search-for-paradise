"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { Destination } from "@/lib/types";
import { DestinationPanel } from "./DestinationPanel";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const DestinationMap = dynamic(() => import("./DestinationMap"), {
  ssr: false,
  loading: () => (
    <p className="grid h-full place-items-center bg-slate-100 text-slate-600">
      Loading map…
    </p>
  ),
});

export function DestinationExplorer({
  destinations,
}: {
  destinations: Destination[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = destinations.find((d) => d.id === selectedId);

  // The panel sits beside (desktop) or below (mobile) the map rather than on top
  // of it, so it never hides the map attribution or the selected marker.
  return (
    <main className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="min-h-0 min-w-0 flex-1">
        <DestinationMap
          destinations={destinations}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />
      </div>
      {selected && (
        <DestinationPanel
          destination={selected}
          onClose={() => setSelectedId(null)}
        />
      )}
    </main>
  );
}
