"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { sendJson } from "@/lib/accounts/client";
import type { SavedTripState } from "@/lib/accounts/save-state";

const MESSAGES = {
  busy: "Too many tries. Wait a minute, then save again.",
  full: "Your list is full. Delete a trip to save this one.",
  same: "Another of your saved trips is already exactly like this.",
  gone: "This trip is no longer in My trips. You can save it again.",
  failed: "Couldn’t save the trip. Try again.",
};
type Message = keyof typeof MESSAGES;

const BUTTON =
  "mt-2 h-11 min-w-0 flex-1 cursor-pointer rounded-lg border px-2 font-semibold disabled:cursor-default disabled:border-line disabled:text-muted";
const MAIN = `${BUTTON} border-brand text-brand enabled:hover:bg-brand-soft`;
const SECOND = `${BUTTON} border-muted text-body enabled:hover:bg-section`;

/** In the trip page's bar on phones: small, a picture over a word or two, beside the main button. */
const IN_BAR = "max-md:mt-0 max-md:flex max-md:h-11 max-md:min-w-16 max-md:flex-none max-md:flex-col max-md:items-center max-md:justify-center max-md:px-1.5 max-md:text-xs";

const SaveIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-2 md:hidden">
    <path d="M5.5 3h9v14L10 13.5 5.5 17z" />
  </svg>
);

/**
 * `trip` is the text after "/trip?". A trip of the person's own (`saved`) can be changed or
 * saved as another; any other is saved as a new one. Someone signed out goes to sign in and
 * comes back with "save=1", which saves a new trip on arrival. It never changes a saved
 * one, so a link made by someone else can't. Saving the same trip twice keeps one.
 * `inBar`: in the trip page's bar at the bottom.
 */
export function SaveTrip({ trip, saved = null, copy = false, inBar = false }: { trip: string; saved?: SavedTripState | null; copy?: boolean; inBar?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(saved);
  /** The trip as saved just now: after an edit the buttons are back. */
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<Message | null>(null);
  const latest = useRef(trip);
  useEffect(() => {
    latest.current = trip;
  }, [trip]);

  async function send(request: () => ReturnType<typeof sendJson>, signInNext: string) {
    setBusy(true);
    setError(null);
    const result = await request();
    if (result.status === 401) {
      router.push(`/sign-in?next=${encodeURIComponent(signInNext)}`);
      return null;
    }
    setBusy(false);
    if (!result.ok) {
      const known = result.status === 404 ? "gone" : (result.error as Message);
      setError(known in MESSAGES ? known : "failed");
    }
    return result;
  }

  async function saveNew() {
    const result = await send(() => sendJson("POST", "/api/trips", { trip }), `/trip?${trip}&save=1`);
    if (!result?.ok || !result.data.id) return;
    setMine({ id: result.data.id, trip });
    setDone(trip);
    // From here on the planner holds that saved trip, with any edit made meanwhile.
    if (window.location.pathname === "/trip") {
      window.history.replaceState(null, "", `?${latest.current}&saved=${result.data.id}`);
    }
  }

  async function saveChanges(id: string) {
    const result = await send(() => sendJson("PATCH", `/api/trips/${id}`, { trip }), `/trip?${trip}&saved=${id}`);
    if (result?.ok) {
      setMine({ id, trip });
      setDone(trip);
    } else if (result?.status === 404) setMine(null);
  }

  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || new URLSearchParams(window.location.search).get("save") !== "1") return;
    arrived.current = true;
    // Off the address first, so a copied link doesn't save the trip for someone else.
    window.history.replaceState(null, "", `?${trip}`);
    void saveNew();
  });

  const unchanged = mine?.trip === trip;
  const look = (classes: string) => (inBar ? `${classes} ${IN_BAR}` : classes);
  const icon = inBar && <SaveIcon />;
  /** Words there is no room for in the bar. */
  const wide = (words: ReactNode) => (inBar ? <span className="max-md:hidden">{words}</span> : words);
  return (
    <>
      {done === trip ? (
        <p role="status" className={`mt-2 flex h-11 items-center justify-center gap-2 text-sm ${inBar ? "max-md:mt-0 max-md:gap-1" : ""}`}>
          Saved.
          <Link href="/trips" prefetch={false} className="py-3 font-semibold text-brand underline">
            My trips
          </Link>
        </p>
      ) : mine ? (
        <div className="flex gap-2 text-sm">
          <button type="button" onClick={() => saveChanges(mine.id)} disabled={busy || unchanged} className={look(MAIN)}>
            {icon}
            <span>Save{wide(" changes")}</span>
          </button>
          <button type="button" onClick={saveNew} disabled={busy || unchanged} className={look(SECOND)}>
            {icon}
            <span>Save {wide("as ")}new{wide(" trip")}</span>
          </button>
        </div>
      ) : (
        <div className="flex">
          <button type="button" onClick={saveNew} disabled={busy} className={look(MAIN)}>
            {icon}
            {busy ? "Saving…" : copy ? "Save a copy" : "Save trip"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 basis-full text-center text-sm text-red-800">
          {MESSAGES[error]}
        </p>
      )}
    </>
  );
}
