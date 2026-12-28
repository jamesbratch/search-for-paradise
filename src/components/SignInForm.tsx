"use client";

import { type FormEvent, useState } from "react";
import { sendJson } from "@/lib/accounts/client";

const problem = (status: number) =>
  status === 429 ? "Too many tries. Wait a while, then try again." : status === 400 ? "Check the email address." : "That didn’t work. Try again.";

const codeProblem = (status: number, error?: string) => {
  if (error === "too-many-codes") return "Too many wrong codes. Use the link in the email, or try a code again tomorrow.";
  if (status === 400) return "That code didn’t work. Use the one in our newest email, or send another email.";
  return problem(status);
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800";
const BUTTON = `h-12 w-full cursor-pointer rounded-lg font-semibold disabled:cursor-wait ${FOCUS}`;
const MAIN = "mt-3 bg-teal-700 text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-600";
/** Outside the component, so React runs it when the element appears and not at every keystroke. */
const focusOnce = (element: HTMLElement | null) => element?.focus();

export function SignInForm({ next, hasGoogle, linkMinutes }: { next: string; hasGoogle: boolean; linkMinutes: number }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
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

  async function signInWithCode(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await sendJson("POST", "/api/account/code", { email: sentTo, code, next });
    if (result.ok && result.data.next) return window.location.assign(result.data.next);
    setBusy(false);
    setError(codeProblem(result.status, result.error));
  }

  const alert = error && (
    <p role="alert" className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
      {error}
    </p>
  );

  if (sentTo) {
    return (
      <>
        {/* Focused, as the button that had the focus is gone. */}
        <div ref={focusOnce} tabIndex={-1} role="status" className="space-y-2 rounded-lg bg-teal-50 p-4 outline-none">
          <p>
            We’ve sent an email to <strong className="wrap-anywhere">{sentTo}</strong>. Type its code below, or use its link. They
            work once, for {linkMinutes} minutes.
          </p>
          <p>
            Check your inbox. If it’s not there within a minute, look in your junk or spam folder and mark it as ‘not spam’ so the
            link works. The code works either way.
          </p>
        </div>
        <form onSubmit={signInWithCode} className="mt-4">
          <label className="font-medium">
            6-digit code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="\s*(\d[\s\-]*){6}"
              title="The 6 digits in the email"
              maxLength={20}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className={`mt-2 h-14 w-full rounded-lg border border-slate-500 bg-white px-3 text-center text-2xl font-semibold tracking-[0.3em] ${FOCUS}`}
            />
          </label>
          <button type="submit" disabled={busy} className={`${BUTTON} ${MAIN}`}>
            Sign in
          </button>
        </form>
        {alert}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setSentTo(null);
            setCode("");
            setError(null);
          }}
          className={`mt-2 h-11 cursor-pointer font-medium text-teal-800 underline ${FOCUS}`}
        >
          Send another email, or use a different address
        </button>
      </>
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
            className={`${BUTTON} flex items-center justify-center gap-3 border border-slate-500 bg-white hover:bg-slate-100`}
          >
            <GoogleMark />
            Continue with Google
          </button>
          <hr className="my-6 border-slate-200" />
        </>
      )}
      <form onSubmit={sendLink}>
        <label className="font-medium">
          {hasGoogle ? "Or use" : "Use"} any email address — we’ll email you a sign-in link
          <input
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={`mt-2 h-12 w-full rounded-lg border border-slate-500 bg-white px-3 text-base font-normal placeholder:text-slate-500 ${FOCUS}`}
          />
        </label>
        <button type="submit" disabled={busy} className={`${BUTTON} ${MAIN}`}>
          Email me a sign-in link
        </button>
      </form>
      {alert}
    </>
  );
}

/** Google's own mark, which its sign-in button must have, in its own colours. */
const GoogleMark = () => (
  <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
