"use client";

import { useEffect, useState } from "react";

/** An answer often takes 5 to 10 seconds, at most about 12 for each question to the AI. */
const SLOW_MS = 3_000;

/**
 * Shown while the AI is asked: `first`, then after 3 seconds that we're still at it, with
 * a bar that moves gently. Goes inside a live region; mount it once per wait.
 */
export function FindingIdeas({ first }: { first: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return first;
  return (
    <>
      Finding ideas for you…
      <span aria-hidden="true" className="mt-2 block h-1 overflow-hidden rounded-full bg-teal-100">
        <span className="block h-full w-1/3 animate-drift rounded-full bg-teal-600 motion-reduce:w-full motion-reduce:animate-pulse" />
      </span>
    </>
  );
}
