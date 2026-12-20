import { Suspense } from "react";
import { IslandPicker } from "@/components/IslandPicker";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-6">
      <p className="text-sm text-slate-600">Island Hopper (working title)</p>
      <h1 className="mt-2 text-2xl font-semibold">Check your islands</h1>
      <p className="mt-1 text-slate-600">
        Choose your dates and the places you want to stay.
      </p>
      {/* The picker reads the URL, which is only known in the browser. */}
      <Suspense fallback={<p className="mt-6 text-slate-600">Loading…</p>}>
        <IslandPicker />
      </Suspense>
    </main>
  );
}
