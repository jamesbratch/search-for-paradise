"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { sendJson } from "@/lib/accounts/client";

const MESSAGES = {
  busy: "Too many tries. Wait a minute, then save again.",
  full: "Your list is full. Delete a trip to save this one.",
  failed: "Couldn’t save the trip. Try again.",
};

/**
 * `trip` is the text after "/trip?". Someone signed out goes to sign in and comes back
 * with "save=1", which saves the trip on arrival. Saving the same trip twice keeps one,
 * so a reload does no harm.
 */
export function SaveTrip({ trip }: { trip: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  /** The trip as last saved: after an edit the button is back. */
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<keyof typeof MESSAGES | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const result = await sendJson("POST", "/api/trips", { trip });
    if (result.status === 401) {
      router.push(`/sign-in?next=${encodeURIComponent(`/trip?${trip}&save=1`)}`);
      return;
    }
    setBusy(false);
    if (result.ok) setSaved(trip);
    else setError(result.error === "busy" || result.error === "full" ? result.error : "failed");
  }

  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || new URLSearchParams(window.location.search).get("save") !== "1") return;
    arrived.current = true;
    // Off the address first, so a copied link doesn't save the trip for someone else.
    window.history.replaceState(null, "", `?${trip}`);
    void save();
  });

  return (
    <>
      {saved === trip ? (
        <p role="status" className="mt-2 flex h-11 items-center justify-center gap-2 text-sm">
          Saved.
          <Link href="/trips" prefetch={false} className="py-3 font-semibold text-teal-800 underline">
            My trips
          </Link>
        </p>
      ) : (
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="mt-2 h-11 w-full cursor-pointer rounded-lg border border-teal-700 font-semibold text-teal-800 hover:bg-teal-50 disabled:cursor-wait disabled:text-slate-600"
        >
          {busy ? "Saving…" : "Save trip"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 text-center text-sm text-red-800">
          {MESSAGES[error]}
        </p>
      )}
    </>
  );
}
