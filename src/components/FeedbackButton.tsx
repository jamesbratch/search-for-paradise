"use client";

import { type FormEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { sendJson } from "@/lib/accounts/client";
import { browserType, MAX_LENGTH, pagePath } from "@/lib/feedback/details";
import { PRIVACY } from "./PrivacyLink";

const FIELD = "mt-1 block w-full rounded-lg border border-muted bg-white px-3 text-base font-normal";
/** 36px, in a 44px tap area. */
const PILL =
  "relative h-9 shrink-0 cursor-pointer rounded-full border border-muted bg-white px-2 text-sm font-medium text-body after:absolute after:-inset-1 hover:bg-section";
const problem = (status: number) =>
  status === 429 ? "Too many messages just now. Wait a while, then try again." : status === 400 ? "Check your answers and the email address." : "That didn’t work. Try again.";

/** A small button, or a link's look by `className`, and its form. What was typed stays until it is sent, even if the form is closed. */
export function FeedbackButton({ className }: { className?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  /** Read when the form opens. Null until then, and with it the form: most pages never need it. */
  const [about, setAbout] = useState<{ page: string; browser: string } | null>(null);
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [error, setError] = useState<string | null>(null);

  function open() {
    // Drawn before it is shown, so that the first field gets the focus.
    flushSync(() => {
      setAbout({ page: pagePath(window.location.pathname), browser: browserType(navigator.userAgent) });
      setError(null);
      if (state === "sent") setState("writing");
    });
    dialog.current?.showModal();
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rating = form.get("rating");
    setState("sending");
    setError(null);
    const result = await sendJson("POST", "/api/feedback", {
      ...Object.fromEntries(["tryingTo", "message", "email", "leaveEmpty"].map((name) => [name, form.get(name)])),
      rating: rating ? Number(rating) : null,
      ...about,
    });
    setState(result.ok ? "sent" : "writing");
    if (!result.ok) setError(problem(result.status));
  }

  const close = () => dialog.current?.close();
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        onClick={open}
        className={className ?? PILL}
      >
        Feedback
      </button>
      <dialog
        ref={dialog}
        // Safari gives no focus back to a button that was tapped.
        onClose={() => button.current?.focus()}
        aria-labelledby={title}
        className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md overflow-y-auto rounded-xl p-5 text-left text-base font-normal text-heading shadow-xl backdrop:bg-black/50"
      >
        {about && (state === "sent" ? (
          <>
            <h2 id={title} className="text-xl font-semibold">
              Feedback
            </h2>
            <p role="status" className="mt-3">
              Thanks — we read every message.
            </p>
            <button type="button" autoFocus onClick={close} className="mt-5 h-11 w-full cursor-pointer rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark">
              Close
            </button>
          </>
        ) : (
          <form onSubmit={send}>
            <h2 id={title} className="text-xl font-semibold">
              Feedback
            </h2>
            <label className="mt-3 block font-medium">
              What were you trying to do? <Optional />
              <input name="tryingTo" maxLength={MAX_LENGTH.tryingTo} className={`${FIELD} h-11`} />
            </label>
            <label className="mt-4 block font-medium">
              What went wrong or could be better?
              <textarea name="message" required rows={4} maxLength={MAX_LENGTH.message} className={`${FIELD} py-2`} />
            </label>
            <fieldset className="mt-4">
              <legend className="font-medium">
                Rate the site, 1 (poor) to 5 (great) <Optional />
              </legend>
              <div className="mt-1 flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label
                    key={n}
                    className="relative grid size-11 cursor-pointer place-items-center rounded-lg border border-muted font-medium text-heading has-checked:border-brand has-checked:bg-pink has-checked:text-heading has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
                  >
                    <input type="radio" name="rating" value={n} aria-label={`${n} out of 5`} className="absolute inset-0 cursor-pointer opacity-0" />
                    {n}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="mt-4 block font-medium">
              Your email, if you’d like a reply <Optional />
              <input type="email" name="email" autoComplete="email" maxLength={MAX_LENGTH.email} className={`${FIELD} h-11`} />
            </label>
            {/* For robots, which fill in every field. */}
            <div aria-hidden="true" className="absolute -left-[9999px]">
              <label>
                Leave this empty
                <input name="leaveEmpty" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <div className="mt-4 rounded-lg bg-section p-3 text-sm">
              <p>We get your answers above, and:</p>
              <p className="mt-1 wrap-anywhere">
                Page: <strong>{about.page}</strong>
                <br />
                Browser: <strong>{about.browser}</strong>
              </p>
              <p className="mt-1">
                Nothing about your trip or account.{" "}
                <a href={PRIVACY} target="_blank" className="underline">
                  Privacy
                </a>
              </p>
            </div>
            {error && (
              <p role="alert" className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
                {error}
              </p>
            )}
            <div className="mt-4 flex gap-3">
              <button
                type="submit"
                disabled={state === "sending"}
                className="h-11 flex-1 cursor-pointer rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark disabled:cursor-wait disabled:bg-line disabled:text-body"
              >
                {state === "sending" ? "Sending…" : "Send"}
              </button>
              <button type="button" onClick={close} className="h-11 cursor-pointer rounded-lg border border-muted px-4 font-semibold text-body hover:bg-section">
                Cancel
              </button>
            </div>
          </form>
        ))}
      </dialog>
    </>
  );
}

const Optional = () => <span className="text-sm font-normal text-body">(optional)</span>;
