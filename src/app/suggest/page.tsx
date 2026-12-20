import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SuggestScreen } from "@/components/SuggestScreen";
import { placeEntries } from "@/lib/place-index";
import { buildCandidates } from "@/lib/suggest/candidates";
import { countryName } from "@/lib/suggest/countries";
import { parseSuggestParams } from "@/lib/suggest/links";
import { toUrlSearchParams } from "@/lib/trip-url";

export const metadata: Metadata = {
  title: "Route suggestions · Island Hopper (working title)",
};

type SearchParams = PageProps<"/suggest">["searchParams"];

export default function SuggestPage({ searchParams }: PageProps<"/suggest">) {
  return (
    <Suspense fallback={<p className="p-4 text-slate-600">Loading…</p>}>
      <Suggest searchParams={searchParams} />
    </Suspense>
  );
}

async function Suggest({ searchParams }: { searchParams: SearchParams }) {
  const state = parseSuggestParams(toUrlSearchParams(await searchParams));
  if (!state) redirect("/");

  return (
    <SuggestScreen
      countryName={countryName(state.countryCode)}
      canSuggest={buildCandidates(state.countryCode, placeEntries).length >= 2}
      initial={state}
    />
  );
}
