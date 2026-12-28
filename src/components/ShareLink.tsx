"use client";

import { useRef, useState, useSyncExternalStore } from "react";

const MESSAGES = {
  copied: "Copied!",
  copyFailed: "Your browser didn’t let us copy it. Select the link above and copy it yourself.",
  shareFailed: "Sharing didn’t open. Copy the link instead.",
};

const BUTTON = "h-11 cursor-pointer rounded-lg px-4 font-semibold";
const MAIN = `${BUTTON} bg-teal-700 text-white hover:bg-teal-800`;
const SECOND = `${BUTTON} border border-teal-700 bg-white text-teal-800 hover:bg-teal-50`;

const never = () => () => {};
/** Phones and tablets. Computers can have a share sheet too, but there people expect to copy. */
const canShare = () => typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;

/** Copies the field's text and says whether it worked: browsers may refuse, and some in-app ones have no clipboard. */
async function copy(field: HTMLInputElement) {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    field.focus();
    field.setSelectionRange(0, field.value.length);
    // The old way, which still works in some of them. On failure the link stays selected.
    return document.execCommand("copy");
  }
}

/** A link to send to friends: always there to select, with a share sheet on phones. */
export function ShareLink({ path, title }: { path: string; title: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<keyof typeof MESSAGES | null>(null);
  // The server knows neither, so its page has the path alone until the browser takes over.
  const origin = useSyncExternalStore(never, () => window.location.origin, () => "");
  const hasSheet = useSyncExternalStore(never, canShare, () => false);
  const url = origin + path;

  async function onCopy() {
    setMessage(null);
    setMessage((await copy(field.current!)) ? "copied" : "copyFailed");
  }

  async function onShare() {
    setMessage(null);
    try {
      await navigator.share({ title, url });
    } catch (error) {
      // Closing the sheet is an AbortError: nothing went wrong.
      if ((error as Error).name !== "AbortError") setMessage("shareFailed");
    }
  }

  return (
    <>
      <input
        ref={field}
        readOnly
        value={url}
        aria-label={`Link to ${title}`}
        onFocus={(event) => event.currentTarget.select()}
        className="mt-2 block h-11 w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 text-base"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {hasSheet && (
          <button type="button" className={MAIN} onClick={onShare}>
            Share link
          </button>
        )}
        <button type="button" className={hasSheet ? SECOND : MAIN} onClick={onCopy}>
          Copy link
        </button>
        <p role="status" className={message === "copied" ? "font-semibold text-teal-800" : "text-amber-950"}>
          {message && MESSAGES[message]}
        </p>
      </div>
    </>
  );
}
