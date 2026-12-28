"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ActionMenu } from "@/components/ActionMenu";
import { ShareLink } from "@/components/ShareLink";
import { sendJson } from "@/lib/accounts/client";
import { MAX_TITLE_LENGTH } from "@/lib/accounts/title";
import { formatDatesWithYear, formatNights } from "@/lib/format";
import { isPastTrip, type TripStatus, tripStatus } from "@/lib/trip-logic";
import { useToday } from "@/lib/use-today";

export type TripCard = {
  id: string;
  title: string;
  shareToken: string | null;
  /** Null when the trip can't be opened any more. */
  route: {
    href: string;
    startDate: string;
    endDate: string;
    nights: number;
    stopCount: number;
    countries: { code: string; name: string }[];
    preview: ReactNode;
  } | null;
};

const HOME = "/";
const SIGN_IN = "/sign-in?next=%2Ftrips";
const LINK = "-mx-2 flex h-11 cursor-pointer items-center px-2 text-sm font-medium disabled:cursor-wait disabled:text-slate-500";
const MAIN = "flex h-11 cursor-pointer items-center justify-center rounded-lg bg-teal-700 px-4 font-semibold text-white hover:bg-teal-800 disabled:cursor-wait";
const GRID = "mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3";
const CARD = "flex flex-col rounded-xl border border-slate-300 bg-white shadow-sm";

/** 🇹🇭 from "TH": a flag is its country code in special letters. Windows shows the letters. */
const flag = (code: string) => String.fromCodePoint(...[...code].map((letter) => letter.charCodeAt(0) + 0x1f1a5));

/**
 * Trips ahead or under way, soonest first, and past ones, latest first. One that can't be
 * opened has no dates to go by: it comes after those ahead.
 */
export function groupTrips(trips: TripCard[], today: string) {
  const isPast = ({ route }: TripCard) => route !== null && isPastTrip(route, today);
  const start = ({ route }: TripCard) => route?.startDate ?? "9999";
  const end = ({ route }: TripCard) => route?.endDate ?? "";
  return {
    ahead: trips.filter((t) => !isPast(t)).sort((a, b) => start(a).localeCompare(start(b))),
    past: trips.filter(isPast).sort((a, b) => end(b).localeCompare(end(a))),
  };
}

/** `serverToday` stands in until the browser says what day it is for the person. */
export function MyTrips({ email, trips, serverToday }: { email: string; trips: TripCard[]; serverToday: string }) {
  const today = useToday() ?? serverToday;
  const { ahead, past } = groupTrips(trips, today);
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
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
          {error}
        </p>
      )}
      {trips.length === 0 ? (
        <NoTrips />
      ) : (
        <>
          <h2 className="sr-only">Upcoming trips</h2>
          <ul className={GRID}>
            <li>
              <Link
                href={HOME}
                prefetch={false}
                className="flex h-full min-h-16 items-center justify-center gap-3 rounded-xl border-2 border-dashed border-teal-700 bg-teal-50 p-4 text-lg font-semibold text-teal-800 hover:bg-teal-100 sm:min-h-48 sm:flex-col"
              >
                <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-teal-700 text-2xl leading-none text-white sm:size-14 sm:text-4xl">
                  +
                </span>
                Plan a new trip
              </Link>
            </li>
            {ahead.map((trip) => (
              <Card key={trip.id} trip={trip} today={today} busy={busy} send={send} />
            ))}
          </ul>
          {past.length > 0 && (
            <>
              <h2 className="mt-10 text-2xl font-semibold">Past trips</h2>
              <ul className={GRID}>
                {past.map((trip) => (
                  <Card key={trip.id} trip={trip} today={today} busy={busy} send={send} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <Account email={email} busy={busy} />
    </>
  );
}

const NoTrips = () => (
  <section className={`${CARD} mt-5 items-center px-4 pt-10 text-center`}>
    <h2 className="text-2xl font-semibold">No trips yet</h2>
    <p className="mt-2 text-slate-700">Plan one, then press “Save trip” to keep it here.</p>
    <Link href={HOME} prefetch={false} className={`${MAIN} mt-5 h-12 px-6`}>
      Plan a new trip
    </Link>
    {/* The favicon's suitcase, cut off at the bottom like the card. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/icon-512.png" alt="" width={160} height={160} className="mt-10" />
  </section>
);

function Card({ trip, today, busy, send }: { trip: TripCard; today: string; busy: boolean; send: (...request: Parameters<typeof sendJson>) => Promise<boolean> }) {
  const [panel, setPanel] = useState<"rename" | "share" | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const path = `/api/trips/${trip.id}`;
  const { route } = trip;

  function closePanel() {
    setPanel(null);
    menuButton.current?.focus();
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title");
    if (await send("PATCH", path, { title })) closePanel();
  }

  async function share() {
    if (trip.shareToken || (await send("POST", `${path}/share`))) setPanel("share");
  }

  return (
    <li className={CARD}>
      {route ? (
        // The same as "Open trip" below, which is the one for the keyboard.
        <Link href={route.href} prefetch={false} tabIndex={-1} className="block overflow-hidden rounded-t-xl">
          {route.preview}
        </Link>
      ) : (
        <div className="h-20 rounded-t-xl bg-slate-200" />
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex min-h-6 items-center justify-between gap-2 text-sm">
          {route && <Status {...tripStatus(route, today)} />}
          {trip.shareToken && <span className="ml-auto rounded-full bg-suitcase px-2.5 py-0.5 font-medium text-slate-900">Shared</span>}
        </div>
        {panel === "rename" ? (
          <form onSubmit={rename} className="mt-1 mb-2">
            <input
              name="title"
              aria-label="Trip name"
              required
              autoFocus
              maxLength={MAX_TITLE_LENGTH}
              defaultValue={trip.title}
              className="h-11 w-full min-w-0 rounded-lg border border-slate-500 px-3 text-base"
            />
            <div className="mt-2 flex items-center gap-4">
              <button type="submit" disabled={busy} className={MAIN}>
                Save
              </button>
              <button type="button" onClick={closePanel} className={`${LINK} mx-0 text-teal-800`}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <h3 className="mt-1 text-xl leading-snug font-semibold wrap-anywhere">{trip.title}</h3>
        )}
        {route ? (
          <>
            <p className="mt-1 text-slate-700">{formatDatesWithYear(route.startDate, route.endDate)}</p>
            <p className="text-slate-700">
              {formatNights(route.nights)} · {route.stopCount} {route.stopCount === 1 ? "stop" : "stops"}{" "}
              {route.countries.map(({ code, name }) => (
                <span key={code} role="img" aria-label={name} title={name} className="ml-1 text-lg leading-none">
                  {flag(code)}
                </span>
              ))}
            </p>
          </>
        ) : (
          <p className="mt-1 text-slate-700">This trip can’t be opened any more.</p>
        )}
        <div className="mt-auto flex gap-2 pt-4">
          {route && (
            <Link href={route.href} prefetch={false} className={`${MAIN} flex-1`}>
              Open trip<span className="sr-only">: {trip.title}</span>
            </Link>
          )}
          <ActionMenu
            label={`More for ${trip.title}`}
            disabled={busy}
            buttonRef={menuButton}
            actions={[
              { label: "Rename", onSelect: () => setPanel("rename") },
              ...(route ? [{ label: trip.shareToken ? "Share link" : "Share", onSelect: share }] : []),
              { label: "Delete", danger: true, onSelect: () => window.confirm(`Delete “${trip.title}”?`) && send("DELETE", path) },
            ]}
          />
        </div>
        {panel === "share" && trip.shareToken && (
          <SharePanel title={trip.title} token={trip.shareToken} busy={busy} onStop={() => send("DELETE", `${path}/share`)} onDone={closePanel} />
        )}
      </div>
    </li>
  );
}

function Status(status: TripStatus) {
  if (status.is === "now") return <p className="font-semibold text-teal-800"><span aria-hidden="true">● </span>Happening now</p>;
  if (status.is === "past") return <p className="font-medium text-slate-600">Past trip</p>;
  return <p className="font-semibold text-teal-800">{status.days === 1 ? "Tomorrow" : `In ${status.days} days`}</p>;
}

function SharePanel({ title, token, busy, onStop, onDone }: { title: string; token: string; busy: boolean; onStop: () => Promise<boolean>; onDone: () => void }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <section ref={box} tabIndex={-1} aria-label={`Share ${title}`} className="mt-3 rounded-lg bg-slate-100 px-3 pt-2 text-sm outline-none">
      <p>
        Anyone with{" "}
        <a href={`/shared/${token}`} className="font-medium text-teal-800 underline">
          this link
        </a>{" "}
        can see the trip’s name and route, not your email.
      </p>
      <ShareLink path={`/shared/${token}`} title={title} />
      <div className="flex gap-6">
        <button type="button" className={`${LINK} text-teal-800`} disabled={busy} onClick={async () => (await onStop()) && onDone()}>
          Stop sharing
        </button>
        <button type="button" className={`${LINK} text-teal-800`} onClick={onDone}>
          Close
        </button>
      </div>
    </section>
  );
}

function Account({ email, busy }: { email: string; busy: boolean }) {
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
    <section aria-label="Account" className="mt-12 border-t border-slate-200 pt-4 text-sm text-slate-600">
      <p className="break-all">Signed in as {email}</p>
      <div className="flex flex-wrap gap-x-6">
        <button type="button" className={`${LINK} underline`} disabled={busy} onClick={signOut}>
          Sign out
        </button>
        <button type="button" className={`${LINK} underline`} disabled={busy} onClick={remove}>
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
