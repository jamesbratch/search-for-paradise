"use client";

import { type FormEvent, useState } from "react";
import { sendJson } from "@/lib/accounts/client";

const problem = (status: number) =>
  status === 429 ? "Too many tries. Wait a while, then try again." : status === 400 ? "Check the email address." : "That didn’t work. Try again.";

export function SignInForm({ next, hasGoogle, linkMinutes }: { next: string; hasGoogle: boolean; linkMinutes: number }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await sendJson("POST", "/api/account/link", { email, next });
    setBusy(false);
    if (result.ok) setSentTo(email);
    else setError(problem(result.status));
  }

  async function openGoogle() {
    setBusy(true);
    setError(null);
    const result = await sendJson("POST", "/api/account/google", { next });
    if (result.ok && result.data.url) return window.location.assign(result.data.url);
    setBusy(false);
    setError(problem(result.status));
  }

  if (sentTo) {
    return (
      <p role="status" className="mt-4 rounded-lg bg-teal-50 p-3 text-sm">
        We’ve sent a sign-in link to <strong className="break-all">{sentTo}</strong>. It works once, for {linkMinutes} minutes.
      </p>
    );
  }
  return (
    <>
      {hasGoogle && (
        <>
          <button
            type="button"
            onClick={openGoogle}
            disabled={busy}
            className="mt-4 h-12 w-full cursor-pointer rounded-lg border border-slate-400 font-semibold hover:bg-slate-100 disabled:cursor-wait"
          >
            Continue with Google
          </button>
          <p className="mt-4 text-center text-sm text-slate-600">or</p>
        </>
      )}
      <form onSubmit={sendLink} className="mt-4">
        <label className="text-sm font-medium">
          Email
          <input
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-400 px-3 text-base font-normal"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="mt-3 h-12 w-full cursor-pointer rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:bg-slate-200 disabled:text-slate-600"
        >
          Email me a sign-in link
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
          {error}
        </p>
      )}
    </>
  );
}
