import { formatNights } from "@/lib/format";
import type { NightsStatus } from "@/lib/trip-logic";

/** Only when the stops' nights don't fill the dates, or pass them. A tap shows or hides NightsNote. */
export function NightsBadge({ status, isOpen, onToggle }: { status: NightsStatus; isOpen: boolean; onToggle: () => void }) {
  return (
    // There without a warning too, so that screen readers say one when it comes.
    <div role="status" className="shrink-0">
      {status.status !== "matches" && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          // 44px high to a finger.
          className="relative block cursor-pointer rounded-full bg-amber-100 px-2.5 py-1 text-sm font-semibold whitespace-nowrap text-amber-950 after:absolute after:inset-x-0 after:-inset-y-2 hover:bg-amber-200"
        >
          {formatNights(status.nights)} {status.status === "under" ? "short" : "too many"}
        </button>
      )}
    </div>
  );
}

/** What the warning means, and what to do. `assigned` are the stops' nights. */
export function NightsNote({ status, assigned }: { status: NightsStatus; assigned: number }) {
  if (status.status === "matches") return null;
  const under = status.status === "under";
  const dates = under ? assigned + status.nights : assigned - status.nights;
  return (
    <p className="mt-2 rounded bg-amber-100 px-2 py-1 text-sm text-amber-950 max-md:mt-0 max-md:mb-2">
      Your dates have {formatNights(dates)}, but your stops add up to {assigned}. {under ? "Add" : "Take off"} {formatNights(status.nights)} with the{" "}
      {under ? "+" : "−"} on a stop, or tap Edit to change your dates.
    </p>
  );
}
