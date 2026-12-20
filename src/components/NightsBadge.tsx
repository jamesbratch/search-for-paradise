import { formatNights } from "@/lib/format";
import type { NightsStatus } from "@/lib/trip-logic";

export function NightsBadge({ status }: { status: NightsStatus }) {
  const matches = status.status === "matches";
  return (
    <p
      role="status"
      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${matches ? "bg-green-100 text-green-900" : "bg-amber-100 text-amber-950"}`}
    >
      {status.status === "matches"
        ? "Matches your dates"
        : `${formatNights(status.nights)} ${status.status === "under" ? "left to assign" : "too many"}`}
    </p>
  );
}
