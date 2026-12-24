"use client";

import { useEffect, useRef, useState } from "react";
import { formatTravelDay } from "@/lib/format";
import { EMBED_HEIGHT_MESSAGE, formEmbedSrc, LEG_SUB_ID } from "@/lib/twelve-go-form";

/** What the frame may do: run 12Go's script and open its search in a new tab. No same-origin. */
export const FORM_SANDBOX = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox";

/** The frame's height until the form says how tall it is. */
const START_HEIGHT = 330;
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 1200;

export const travelDayNote = (date: string) => `Set the date to ${formatTravelDay(date)}, your travel day.`;

/** On flight legs, where flights lead: one quieter line for the ground options. */
export const QUIET_SEARCH_PROMPT = "Ferry or bus instead?";
export const QUIET_SEARCH_ACTION = "Search on 12Go";

/**
 * "Search this leg on 12Go": on tap, 12Go's own search form, prefilled with both
 * places, in a sandboxed frame. Nothing from 12Go loads until the tap. `quiet`
 * (flight legs): "Ferry or bus instead? Search on 12Go", opening the same form.
 */
export function TwelveGoSearch({ from, to, date, quiet = false }: { from: string; to: string; date: string; quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  if (open) return <TwelveGoForm from={from} to={to} date={date} subId={LEG_SUB_ID} />;
  return quiet ? (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="-mx-3 flex h-11 w-[calc(100%+1.5rem)] cursor-pointer items-center px-3 text-left text-slate-600"
    >
      {QUIET_SEARCH_PROMPT}&nbsp;<span className="font-semibold text-teal-800 hover:underline">{QUIET_SEARCH_ACTION}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="-mx-3 flex h-11 w-[calc(100%+1.5rem)] cursor-pointer items-center px-3 text-left text-sm font-semibold text-teal-800 hover:underline"
    >
      Search this leg on 12Go
    </button>
  );
}

/** The frame's height from the embed page's message, or null if the message is not its own. */
export function frameHeight(event: Pick<MessageEvent, "source" | "data">, frame: Window | null | undefined): number | null {
  if (!frame || event.source !== frame) return null;
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null) return null;
  const { type, height } = data as { type?: unknown; height?: unknown };
  if (type !== EMBED_HEIGHT_MESSAGE || typeof height !== "number" || !Number.isFinite(height)) return null;
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(height)));
}

export function TwelveGoForm({ from, to, date, subId }: { from: string; to: string; date: string; subId: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(START_HEIGHT);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const next = frameHeight(event, frameRef.current?.contentWindow);
      if (next !== null) setHeight(next);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="mt-1 mb-2">
      <p className="mb-1 font-semibold text-slate-800">{travelDayNote(date)}</p>
      <iframe
        ref={frameRef}
        src={formEmbedSrc({ from, to, subId })}
        title={`Search ${from} to ${to} on 12Go`}
        sandbox={FORM_SANDBOX}
        referrerPolicy="no-referrer"
        loading="lazy"
        style={{ height }}
        className="block w-full max-w-full border-0"
      />
    </div>
  );
}
