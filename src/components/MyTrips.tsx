"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { sendJson } from "@/lib/accounts/client";
import { MAX_TITLE_LENGTH } from "@/lib/accounts/title";

export type TripRow = {
  id: string;
  title: string;
  /** Null when the trip can't be opened any more. */
  href: string | null;
  dates: string | null;
  shareToken: string | null;
};

const SIGN_IN = "/sign-in?next=%2Ftrips";
const LINK = "-mx-2 flex h-11 cursor-pointer items-center px-2 text-sm font-medium text-teal-800 disabled:cursor-wait disabled:text-slate-500";

export function MyTrips({ email, trips }: { email: string; trips: TripRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Sends a change, then reads the list again. True when it worked. */
  async function send(...request: Parameters<typeof sendJson>) {
    setBusy(true);
    setError(null);
    const result = await sendJson(...request);
    setBusy(false);
    if (result.status === 401) router.push(SIGN_IN);
    else if (!result.ok) setError(result.status === 429 ? "Too many changes. Wait a minute." : "That didn’t work. Try again.");
    else router.refresh();
    return result.ok;
  }

  return (
    <>
      <p className="text-sm break-all text-slate-600">{email}</p>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
          {error}
        </p>
      )}
      {trips.length === 0 ? (
        <p className="mt-6 text-slate-700">No saved trips yet. Plan one, then press “Save trip”.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
          {trips.map((trip) => (
            <Row key={trip.id} trip={trip} busy={busy} send={send} />
          ))}
        </ul>
      )}
      <Account busy={busy} />
    </>
  );
}

function Row({ trip, busy, send }: { trip: TripRow; busy: boolean; send: (...request: Parameters<typeof sendJson>) => Promise<boolean> }) {
  const [renaming, setRenaming] = useState(false);
  const path = `/api/trips/${trip.id}`;

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title");
    if (await send("PATCH", path, { title })) setRenaming(false);
  }

  return (
    <li className="py-3">
      {renaming ? (
        <form onSubmit={rename} className="flex gap-2">
          <input
            name="title"
            aria-label="Trip name"
            required
            autoFocus
            maxLength={MAX_TITLE_LENGTH}
            defaultValue={trip.title}
            className="h-11 min-w-0 flex-1 rounded-lg border border-slate-400 px-3 text-base"
          />
          <button type="submit" disabled={busy} className="h-11 cursor-pointer rounded-lg bg-teal-700 px-4 font-semibold text-white">
            Save
          </button>
        </form>
      ) : trip.href ? (
        <Link href={trip.href} prefetch={false} className="font-semibold break-words text-teal-800 underline">
          {trip.title}
        </Link>
      ) : (
        <p className="font-semibold break-words">{trip.title}</p>
      )}
      <p className="text-sm text-slate-600">{trip.dates ?? "This trip can’t be opened any more."}</p>
      <div className="flex flex-wrap gap-x-6">
        <button type="button" className={LINK} onClick={() => setRenaming(!renaming)}>
          {renaming ? "Cancel" : "Rename"}
        </button>
        {trip.href && !trip.shareToken && (
          <button type="button" className={LINK} disabled={busy} onClick={() => send("POST", `${path}/share`)}>
            Share
          </button>
        )}
        <button
          type="button"
          className={LINK}
          disabled={busy}
          onClick={() => window.confirm(`Delete “${trip.title}”?`) && send("DELETE", path)}
        >
          Delete
        </button>
      </div>
      {trip.shareToken && (
        <div className="rounded-lg bg-slate-100 px-3 pt-2 text-sm">
          <p>
            Anyone with{" "}
            <a href={`/shared/${trip.shareToken}`} className="font-medium text-teal-800 underline">
              this link
            </a>{" "}
            can see the trip’s name and route, not your email.
          </p>
          <div className="flex flex-wrap gap-x-6">
            <button
              type="button"
              className={LINK}
              onClick={() => navigator.clipboard.writeText(`${window.location.origin}/shared/${trip.shareToken}`)}
            >
              Copy link
            </button>
            <button type="button" className={LINK} disabled={busy} onClick={() => send("DELETE", `${path}/share`)}>
              Stop sharing
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function Account({ busy }: { busy: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<"again" | "failed" | null>(null);

  async function signOut() {
    const result = await sendJson("POST", "/api/account/sign-out");
    if (result.ok) router.push("/");
    else setMessage("failed");
  }

  async function remove() {
    if (!window.confirm("Delete your account, all your trips and their share links? This can’t be undone.")) return;
    const result = await sendJson("DELETE", "/api/account");
    if (result.ok) router.push("/");
    else setMessage(result.error === "sign-in-again" ? "again" : "failed");
  }

  return (
    <section aria-label="Account" className="mt-8">
      <div className="flex flex-wrap gap-x-6">
        <button type="button" className={LINK} disabled={busy} onClick={signOut}>
          Sign out
        </button>
        <button type="button" className={LINK} disabled={busy} onClick={remove}>
          Delete account
        </button>
      </div>
      {message && (
        <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
          {message === "again" ? (
            <>
              To delete your account,{" "}
              <a href={SIGN_IN} className="font-semibold underline">
                sign in again
              </a>{" "}
              first.
            </>
          ) : (
            "That didn’t work. Try again."
          )}
        </p>
      )}
    </section>
  );
}
