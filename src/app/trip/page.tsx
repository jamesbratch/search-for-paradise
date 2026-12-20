import type { Metadata } from "next";
import { Suspense } from "react";
import { TripPlanner } from "@/components/TripPlanner";

export const metadata: Metadata = {
  title: "Your route · Island Hopper (working title)",
};

export default function TripPage() {
  return (
    // The planner reads the trip from the URL, which is only known in the browser.
    <Suspense
      fallback={<p className="p-4 text-slate-600">Loading your route…</p>}
    >
      <TripPlanner />
    </Suspense>
  );
}
