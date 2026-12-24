// SERVER ONLY. One gate for every request to 12Go: after a block (403, 429 or a bot
// check) nothing at all is sent to 12Go until the wait is over: no name lookups and
// no timetables. 6 hours, doubling on each block in a row, at most 48 hours.

import { createMemoryStore, FOREVER, type Store } from "../store";

export const BLOCK_WAIT_MS = 6 * 60 * 60 * 1000;
export const MAX_BLOCK_WAIT_MS = 48 * 60 * 60 * 1000;

export type BlockGate = ReturnType<typeof createBlockGate>;

/** True when 12Go's answer is a block, not an answer: stop asking. */
export const isBlockResponse = (status: number, headers: Headers, text: string) =>
  status === 403 || status === 429 || headers.get("x-amzn-waf-action") !== null || /captcha/i.test(text);

export function createBlockGate({
  now = Date.now,
  log = (line: string) => console.warn(line),
  store = createMemoryStore(),
}: { now?: () => number; log?: (line: string) => void; store?: Store } = {}) {
  /** `streak`: blocks in a row, with no answer from 12Go in between. */
  let { until, streak } = store.get<{ until: number; streak: number }>("gate", now()) ?? { until: 0, streak: 0 };
  const save = () => store.set("gate", { until, streak }, FOREVER);

  return {
    /** False while blocked: send nothing to 12Go. */
    isOpen: () => now() >= until,
    blockedUntil: () => (now() < until ? until : null),
    /** 12Go blocked a request: wait 6 h, 12 h, 24 h, then 48 h. */
    block(reason: string) {
      // Requests already on their way when the first block came don't count twice.
      if (now() < until) return;
      streak++;
      const wait = Math.min(BLOCK_WAIT_MS * 2 ** (streak - 1), MAX_BLOCK_WAIT_MS);
      until = now() + wait;
      save();
      log(
        `[12go] blocked (${reason}): no requests to 12Go for ${wait / 3_600_000} h, until ${new Date(until).toISOString()} (block ${streak} in a row)`,
      );
    },
    /** 12Go answered normally: the next block waits 6 hours again. */
    answered() {
      if (streak === 0) return;
      streak = 0;
      save();
    },
  };
}
