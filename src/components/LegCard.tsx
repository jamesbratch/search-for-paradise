"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FlightPreview } from "@/lib/flights/preview";
import { legTransport } from "@/lib/leg-transport";
import { buildLeg, isFlightLeg, type PlaceTransport } from "@/lib/legs";
import { withoutImpossibleDrives } from "@/lib/timetable/plausible";
import type { Place } from "@/lib/types";
import { loadFlights } from "./flight-info";
import { type LegInfo, legKey, loadLeg, NO_LEG_INFO } from "./leg-info";
import { LegCardView } from "./LegCardView";
import { loadedRoadInfo, loadRoad, noRoadInfoOnServer, subscribeRoadInfo } from "./road-info";

/** After this long the card says it is still checking, so it doesn't look stuck. */
export const SLOW_MS = 5000;

/**
 * Getting from one stop to the next: a rough guide and a link to 12Go. 12Go's
 * typical timetable, and recent flight prices on a flight leg, are asked for only
 * once the card is on screen.
 */
export function LegCard({
  from,
  to,
  fromTransport,
  toTransport,
  date,
  today,
  adults,
  twelveGoForm = false,
}: {
  from: Place;
  to: Place;
  fromTransport: PlaceTransport;
  toTransport: PlaceTransport;
  date: string;
  today: string | null;
  /** Travellers, for Aviasales' search. */
  adults: number;
  twelveGoForm?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const [loaded, setLoaded] = useState<{ key: string; info: LegInfo } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const key = `${from.id}>${to.id}`;
  const info = loaded?.key === key ? loaded.info : NO_LEG_INFO;
  // Checked here, as it is shown: our server and the browser both keep timetables, from
  // before a change to the rule too.
  const timetable = info.timetable && withoutImpossibleDrives(info.timetable, from, to);
  /** Set once the card is on screen and the request has started. */
  const [requested, setRequested] = useState<string | null>(null);
  const checking = loaded?.key !== key;
  const waiting = checking && requested === key;
  const [slowKey, setSlowKey] = useState<string | null>(null);

  const leg = buildLeg({
    from,
    to,
    fromTransport: { ...fromTransport, twelveGoSlug: fromTransport.twelveGoSlug ?? info.slugs.from },
    toTransport: { ...toTransport, twelveGoSlug: toTransport.twelveGoSlug ?? info.slugs.to },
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
        setRequested(`${from.id}>${to.id}`);
        loadLeg(from.id, to.id).then((result) => {
          if (!cancelled) setLoaded({ key: `${from.id}>${to.id}`, info: result });
        });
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

  const road = useSyncExternalStore(subscribeRoadInfo, loadedRoadInfo, noRoadInfoOnServer).get(legKey(from.id, to.id));
  const transport = legTransport({ leg, timetable, checking, today, liveFlightsUrl: flightPreview?.liveUrl, road });
  // Only once 12Go has answered without a timetable: with one, the card has no use for it.
  const wantsRoad = !checking && transport.tier === "road";
  useEffect(() => {
    if (wantsRoad) loadRoad(from.id, to.id);
  }, [wantsRoad, from.id, to.id]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlowKey(key), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlowKey(null);
    };
  }, [waiting, key]);

  return (
    <section
      ref={ref}
      aria-label={`Getting from ${from.name} to ${to.name}`}
      className="my-2 rounded-lg border border-dashed border-slate-300 px-3 pt-1.5 text-xs text-slate-700"
    >
      <LegCardView
        leg={leg}
        transport={transport}
        timetable={timetable}
        unavailable={loaded?.key === key && info.status === "unavailable"}
        checking={checking}
        slow={slowKey === key}
        flights={flightPreview}
        flightsChecking={flightsChecking}
        twelveGoForm={twelveGoForm}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
    </section>
  );
}
