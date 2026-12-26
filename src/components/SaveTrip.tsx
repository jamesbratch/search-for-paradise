"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
  "mt-2 h-11 min-w-0 flex-1 cursor-pointer rounded-lg border px-2 font-semibold disabled:cursor-default disabled:border-slate-200 disabled:text-slate-500";
const MAIN = `${BUTTON} border-teal-700 text-teal-800 enabled:hover:bg-teal-50`;
const SECOND = `${BUTTON} border-slate-400 text-slate-700 enabled:hover:bg-slate-100`;

/**
 * `trip` is the text after "/trip?". A trip of the person's own (`saved`) can be changed or
 * saved as another; any other is saved as a new one. Someone signed out goes to sign in and
 * comes back with "save=1", which saves a new trip on arrival. It never changes a saved
 * one, so a link made by someone else can't. Saving the same trip twice keeps one.
 */
export function SaveTrip({ trip, saved = null, copy = false }: { trip: string; saved?: SavedTripState | null; copy?: boolean }) {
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
  return (
    <>
      {done === trip ? (
        <p role="status" className="mt-2 flex h-11 items-center justify-center gap-2 text-sm">
          Saved.
          <Link href="/trips" prefetch={false} className="py-3 font-semibold text-teal-800 underline">
            My trips
          </Link>
        </p>
      ) : mine ? (
        <div className="flex gap-2 text-sm">
          <button type="button" onClick={() => saveChanges(mine.id)} disabled={busy || unchanged} className={MAIN}>
            Save changes
          </button>
          <button type="button" onClick={saveNew} disabled={busy || unchanged} className={SECOND}>
            Save as new trip
          </button>
        </div>
      ) : (
        <div className="flex">
          <button type="button" onClick={saveNew} disabled={busy} className={MAIN}>
            {busy ? "Saving…" : copy ? "Save a copy" : "Save trip"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-center text-sm text-red-800">
          {MESSAGES[error]}
        </p>
      )}
    </>
  );
}
