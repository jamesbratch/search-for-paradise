import { formatNights } from "@/lib/format";
import type { NightsStatus } from "@/lib/trip-logic";

/** `small`: a tick, or a short chip, with the same words for screen readers. */
export function NightsBadge({ status, small = false }: { status: NightsStatus; small?: boolean }) {
  const matches = status.status === "matches";
  const words = matches
    ? "Matches your dates"
    : `${formatNights(status.nights)} ${status.status === "under" ? "left to assign" : "too many"}`;
  const colours = matches ? "bg-brand-soft text-brand" : "bg-amber-100 text-amber-950";
  if (!small) return <p role="status" className={`rounded-full px-2.5 py-1 text-sm font-semibold ${colours}`}>{words}</p>;
  return (
    <p role="status" className={`shrink-0 rounded-full text-sm font-semibold ${matches ? "p-1" : "px-2 py-0.5"} ${colours}`}>
      <span className="sr-only">{words}</span>
      {matches ? (
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-3">
          <path d="m4 10.5 4 4 8-9" />
        </svg>
      ) : (
        <span aria-hidden="true">
          {status.nights} {status.status === "under" ? "left" : "over"}
        </span>
      )}
    </p>
  );
}
