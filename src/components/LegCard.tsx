"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FlightPreview } from "@/lib/flights/preview";
import { legTransport } from "@/lib/leg-transport";
import { buildLeg, isFlightLeg, type PlaceTransport } from "@/lib/legs";
import type { Place } from "@/lib/types";
import { loadFlights } from "./flight-info";
import { LegCardView } from "./LegCardView";
import { legKey, loadedRoadInfo, loadRoad, noRoadInfoOnServer, subscribeRoadInfo } from "./road-info";

/**
 * Getting from one stop to the next: a rough guide and a link to 12Go. Recent flight
 * prices, or a road's length, are asked for only once the card is on screen.
 */
export function LegCard({
  from,
  to,
  fromTransport,
  toTransport,
  date,
  adults,
}: {
  from: Place;
  to: Place;
  fromTransport: PlaceTransport;
  toTransport: PlaceTransport;
  date: string;
  /** Travellers, for Aviasales' search. */
  adults: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const key = legKey(from.id, to.id);
  /** The leg whose card has been on screen. */
  const [seen, setSeen] = useState<string | null>(null);

  const leg = buildLeg({
    from,
    to,
    fromTransport,
    toTransport,
    date,
  });
  const isFlight = isFlightLeg(leg);
  const flightKey = `${key}|${date}|${adults}`;
  const [flights, setFlights] = useState<{ key: string; preview: FlightPreview } | null>(null);
  const [flightsRequested, setFlightsRequested] = useState<string | null>(null);
  const flightPreview = flights?.key === flightKey ? flights.preview : null;
  const flightsChecking = flightsRequested === flightKey && !flightPreview;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        setSeen(legKey(from.id, to.id));
        if (isFlight) {
          const requestKey = `${from.id}>${to.id}|${date}|${adults}`;
          setFlightsRequested(requestKey);
          loadFlights(from.id, to.id, date, adults).then((preview) => {
            if (!cancelled) setFlights({ key: requestKey, preview });
          });
        }
      },
      { rootMargin: "100px" },
    );
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [from.id, to.id, isFlight, date, adults]);

  const road = useSyncExternalStore(subscribeRoadInfo, loadedRoadInfo, noRoadInfoOnServer).get(key);
  const transport = legTransport({ leg, liveFlightsUrl: flightPreview?.liveUrl, road });
  const wantsRoad = seen === key && transport.tier === "road";
  useEffect(() => {
    if (wantsRoad) loadRoad(from.id, to.id);
  }, [wantsRoad, from.id, to.id]);

  return (
    <section
      ref={ref}
      aria-label={`Getting from ${from.name} to ${to.name}`}
      className="my-2 rounded-lg border border-dashed border-slate-300 px-3 pt-1.5 text-xs text-slate-700"
    >
      <LegCardView
        leg={leg}
        transport={transport}
        flights={flightPreview}
        flightsChecking={flightsChecking}
      />
    </section>
  );
}
