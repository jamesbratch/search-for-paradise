"use client";

import { useEffect, useRef, useState } from "react";
import { buildLeg, type PlaceTransport } from "@/lib/legs";
import type { Timetable } from "@/lib/timetable/types";
import type { Place } from "@/lib/types";
import { LegCardView } from "./LegCardView";

/** One request per leg per page load, shared by every card showing that leg. */
const requests = new Map<string, Promise<Timetable | null>>();

function loadTimetable(fromId: string, toId: string): Promise<Timetable | null> {
  const key = `${fromId}>${toId}`;
  let request = requests.get(key);
  if (!request) {
    const query = new URLSearchParams({ from: fromId, to: toId });
    request = fetch(`/api/timetable?${query}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { timetable?: Timetable | null } | null) => body?.timetable ?? null)
      .catch(() => null);
    // A failed request may be retried on the next page load, not straight away.
    requests.set(key, request);
  }
  return request;
}

/**
 * Getting from one stop to the next: a rough guide and a link to 12Go. 12Go's
 * typical timetable is asked for only once the card is on screen.
 */
export function LegCard({
  from,
  to,
  fromTransport,
  toTransport,
  date,
  today,
}: {
  from: Place;
  to: Place;
  fromTransport: PlaceTransport;
  toTransport: PlaceTransport;
  date: string;
  today: string | null;
}) {
  const ref = useRef<HTMLElement>(null);
  const [loaded, setLoaded] = useState<{ key: string; timetable: Timetable | null } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const key = `${from.id}>${to.id}`;
  const timetable = loaded?.key === key ? loaded.timetable : null;
  /** Set once the card is on screen and the request has started. */
  const [requested, setRequested] = useState<string | null>(null);
  const checking = requested === key && loaded?.key !== key;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        setRequested(`${from.id}>${to.id}`);
        loadTimetable(from.id, to.id).then((result) => {
          if (!cancelled) setLoaded({ key: `${from.id}>${to.id}`, timetable: result });
        });
      },
      { rootMargin: "100px" },
    );
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [from.id, to.id]);

  const leg = buildLeg({
    from,
    to,
    fromTransport,
    toTransport,
    timetableLink: timetable?.routes[0]?.link ?? null,
    date,
    today,
  });

  return (
    <section
      ref={ref}
      aria-label={`Getting from ${from.name} to ${to.name}`}
      className="my-2 rounded-lg border border-dashed border-slate-300 px-3 pt-1.5 text-xs text-slate-700"
    >
      <LegCardView
        leg={leg}
        timetable={timetable}
        checking={checking}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        today={today}
      />
    </section>
  );
}
