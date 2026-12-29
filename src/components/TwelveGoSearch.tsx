"use client";

import { useEffect, useRef, useState } from "react";
import { count } from "@/lib/counts/client";
import { formatTravelDay } from "@/lib/format";
import { AffiliateTag } from "./Affiliate";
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

/** 12Go on a local trip, which few book ahead: plain text, not a button in bold. */
export const QUIET_LINK = "text-slate-600 underline underline-offset-2 group-hover:text-slate-900";
export const MAIN_LINK = "text-sm font-semibold text-teal-800 group-hover:underline";
/** Beside QUIET_SEARCH_PROMPT. */
export const FLIGHT_LINK = "font-semibold text-teal-800 group-hover:underline";
export const SEARCH_LABEL = "Search this leg on 12Go";

const ROW = "group -mx-3 flex h-11 w-[calc(100%+1.5rem)] cursor-pointer items-center gap-1.5 px-3 text-left";

/**
 * Only with TWELVE_GO_FORM on; without it the same words are a plain link (LegCardView).
 * "Search this leg on 12Go": on tap, 12Go's own search form, prefilled with both
 * places, in a sandboxed frame. Nothing from 12Go loads until the tap. `quiet` opens the
 * same form from a lighter line: "Ferry or bus instead? Search on 12Go" on flight legs,
 * the same words as plain text on local trips. The tap on our button is what is counted:
 * nothing is counted in 12Go's form.
 */
export function TwelveGoSearch({ from, to, date, quiet }: { from: string; to: string; date: string; quiet?: "flight" | "local" }) {
  const [open, setOpen] = useState(false);
  if (open) return <TwelveGoForm from={from} to={to} date={date} subId={LEG_SUB_ID} />;
  function openForm() {
    count("click-12go");
    setOpen(true);
  }
  return quiet === "flight" ? (
    <button
      type="button"
      onClick={openForm}
      className={`${ROW} text-slate-600`}
    >
      <span>
        {QUIET_SEARCH_PROMPT}&nbsp;<span className={FLIGHT_LINK}>{QUIET_SEARCH_ACTION}</span>
      </span>
      <AffiliateTag />
    </button>
  ) : (
    <button
      type="button"
      onClick={openForm}
      className={ROW}
    >
      <span className={quiet === "local" ? QUIET_LINK : MAIN_LINK}>{SEARCH_LABEL}</span>
      <AffiliateTag />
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
