"use client";

import { useEffect, useRef, useState } from "react";
import { buildLeg, type PlaceTransport } from "@/lib/legs";
import type { Timetable } from "@/lib/timetable/types";
import type { Place } from "@/lib/types";
import { LegCardView } from "./LegCardView";

type LegInfo = {
  timetable: Timetable | null;
  /** 12Go's slugs, when the server knows them (resolved, never guessed). */
  slugs: { from: string | null; to: string | null };
};

const NOTHING: LegInfo = { timetable: null, slugs: { from: null, to: null } };

/** One request per leg per page load, shared by every card showing that leg. */
const requests = new Map<string, Promise<LegInfo>>();

function loadLeg(fromId: string, toId: string): Promise<LegInfo> {
  const key = `${fromId}>${toId}`;
  let request = requests.get(key);
  if (!request) {
    const query = new URLSearchParams({ from: fromId, to: toId });
    request = fetch(`/api/timetable?${query}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: Partial<LegInfo> | null) => ({
        timetable: body?.timetable ?? null,
        slugs: { from: body?.slugs?.from ?? null, to: body?.slugs?.to ?? null },
      }))
      .catch(() => NOTHING);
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
  const [loaded, setLoaded] = useState<{ key: string; info: LegInfo } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const key = `${from.id}>${to.id}`;
  const info = loaded?.key === key ? loaded.info : NOTHING;
  const { timetable } = info;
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
        loadLeg(from.id, to.id).then((result) => {
          if (!cancelled) setLoaded({ key: `${from.id}>${to.id}`, info: result });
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
    fromTransport: { ...fromTransport, twelveGoSlug: fromTransport.twelveGoSlug ?? info.slugs.from },
    toTransport: { ...toTransport, twelveGoSlug: toTransport.twelveGoSlug ?? info.slugs.to },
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
