// SERVER ONLY. Keeps sign-in codes from being guessed. Better Auth ends a code after
// CODE_TRIES wrong tries, but a new email starts that count again: these don't.

import { createStoredLimiter } from "../rate-limit";
import type { Store } from "../store";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Wrong codes a day for one email address, whoever types them: one in 100,000 that a day's guesses hit. */
export const WRONG_CODES_PER_ADDRESS = 10;
/** Wrong codes a day from one visitor, for any addresses. */
export const WRONG_CODES_PER_VISITOR = 20;

/** One connection has a whole /64 of IPv6 addresses, so they count as one visitor. */
export function networkOf(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const [before, after] = [head, tail].map((part) => part.split(":").filter(Boolean));
  const groups = ip.includes("::") ? [...before, ...Array(Math.max(0, 8 - before.length - after.length)).fill("0"), ...after] : before;
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** `address` is a keyed hash of the email address, never the address itself. */
export function createCodeGuard(store: Store) {
  const addresses = createStoredLimiter(store, "code-address", WRONG_CODES_PER_ADDRESS, DAY_MS);
  const visitors = createStoredLimiter(store, "code-visitor", WRONG_CODES_PER_VISITOR, DAY_MS);
  return {
    /** Counts a try before the code is looked at, so many at once can't slip past. False when there are none left. */
    tryCode(address: string, visitor: string, now = Date.now()): boolean {
      const network = networkOf(visitor);
      if (!addresses.hasRoom(address, now) || !visitors.hasRoom(network, now)) return false;
      return addresses(address, now) && visitors(network, now);
    },
    /** The code was right: that try doesn't count. */
    codeWorked(address: string, visitor: string, now = Date.now()): void {
      addresses.giveBack(address, now);
      visitors.giveBack(networkOf(visitor), now);
    },
  };
}
