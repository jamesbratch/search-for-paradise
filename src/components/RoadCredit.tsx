"use client";

import { useSyncExternalStore } from "react";
import type { Place } from "@/lib/types";
import { legKey, loadedLegInfo, noLegInfoOnServer, subscribeLegInfo } from "./leg-info";
import { loadedRoadInfo, noRoadInfoOnServer, subscribeRoadInfo } from "./road-info";

const LINK = "underline hover:text-slate-900";

/** The credit openrouteservice asks for, while a leg of the route shows a road distance. */
export function RoadCredit({ places }: { places: Pick<Place, "id">[] }) {
  const roads = useSyncExternalStore(subscribeRoadInfo, loadedRoadInfo, noRoadInfoOnServer);
  const legs = useSyncExternalStore(subscribeLegInfo, loadedLegInfo, noLegInfoOnServer);
  const shown = places.slice(1).some((to, i) => {
    const key = legKey(places[i].id, to.id);
    // A card with 12Go's timetable shows that instead.
    return roads.has(key) && !legs.get(key)?.timetable;
  });
  if (!shown) return null;
  return (
    <p className="mt-3 text-[11px] leading-4 text-slate-600">
      Road distances and times: ©{" "}
      <a href="https://openrouteservice.org/" target="_blank" rel="noopener noreferrer" className={LINK}>
        openrouteservice
      </a>{" "}
      by HeiGIT | Data from{" "}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className={LINK}>
        OpenStreetMap
      </a>
    </p>
  );
}
