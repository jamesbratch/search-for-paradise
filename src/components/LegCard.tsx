"use client";

import { useEffect, useRef, useState } from "react";
import { buildLeg, type PlaceTransport } from "@/lib/legs";
import type { Place } from "@/lib/types";
import { type LegInfo, loadLeg, NO_LEG_INFO } from "./leg-info";
import { LegCardView } from "./LegCardView";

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
  const info = loaded?.key === key ? loaded.info : NO_LEG_INFO;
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
        gap={loaded?.key === key && info.status !== "ok" ? info.status : null}
        checking={checking}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        today={today}
      />
    </section>
  );
}
