"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { count } from "@/lib/counts/client";
import { TWELVE_GO_HOME } from "@/lib/legs";
import { FORM_READY, FORM_WAIT_MS, TWELVE_GO_FORM } from "@/lib/twelve-go-form";
import { closeForm, openForm, openFormLeg, subscribeOpenForm } from "./open-form";

/**
 * "Search this leg on 12Go": a tap opens 12Go's own search form in its place. Nothing of
 * 12Go's loads before the tap, and opening another leg's form closes this one.
 */
export function TwelveGoSearch({ legKey, travelling, label, className, children }: {
  legKey: string;
  /** The leg's day and places in our own words, shown above the button or form. */
  travelling: string;
  /** Names the form for screen readers. */
  label: string;
  className: string;
  children: ReactNode;
}) {
  const open = useSyncExternalStore(subscribeOpenForm, () => openFormLeg() === legKey, () => false);
  // Coming back to the page, or to the leg, needs a new tap.
  useEffect(() => () => closeForm(legKey), [legKey]);
  if (open) return <TwelveGoForm travelling={travelling} label={label} />;
  return (
    <>
      <p className="mt-1">{travelling}</p>
      <button
        type="button"
        onClick={() => {
          count("click-12go");
          openForm(legKey);
        }}
        className={className}
      >
        {children}
      </button>
    </>
  );
}

function TwelveGoForm({ travelling, label }: { travelling: string; label: string }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => region.current?.focus({ preventScroll: true }), []);

  const slot = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    // A fragment made this way runs its scripts, as the same HTML in a page would.
    element.append(document.createRange().createContextualFragment(TWELVE_GO_FORM));
    const failed = () => setState("failed");
    element.querySelector("script")?.addEventListener("error", failed);
    const timer = setTimeout(failed, FORM_WAIT_MS);
    const observer = new MutationObserver(() => {
      if (!element.querySelector(FORM_READY)) return;
      clearTimeout(timer);
      observer.disconnect();
      setState("ready");
    });
    observer.observe(element, { childList: true, subtree: true });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      element.replaceChildren();
    };
  }, []);

  return (
    <div ref={region} tabIndex={-1} role="group" aria-label={label} className="mt-1 mb-2 outline-none">
      {/* The form opens empty, on a date of its own: we never fill it in. */}
      <p>
        {travelling}
        {state !== "failed" && " Enter these places and set this date in the form below."}
      </p>
      {state === "failed" ? (
        <p role="status" className="py-2">
          12Go’s search form didn’t load.{" "}
          <a href={TWELVE_GO_HOME} target="_blank" rel="sponsored noopener noreferrer" data-link-source="12go" className="inline-block py-2 font-semibold text-teal-800 underline">
            Search on 12Go
            <span aria-hidden="true">&nbsp;↗</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      ) : (
        <>
          {state === "loading" && <p role="status" className="py-1 text-slate-600">Loading 12Go’s search form…</p>}
          {/* Only 12Go's code goes in here. Taps in it aren't counted (CountClicks). */}
          <div ref={slot} data-uncounted="" className="mt-1" />
        </>
      )}
    </div>
  );
}
