import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SuggestScreen } from "@/components/SuggestScreen";
import { placeEntries } from "@/lib/place-index";
import { currencySchema, adultsSchema } from "@/lib/schemas";
import { buildCandidates } from "@/lib/suggest/candidates";
import { countryName } from "@/lib/suggest/countries";
import { countryCodeSchema } from "@/lib/suggest/options";
import { DEFAULT_ADULTS, DEFAULT_CURRENCY, toUrlSearchParams } from "@/lib/trip-url";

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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

async function Suggest({ searchParams }: { searchParams: SearchParams }) {
  const params = toUrlSearchParams(await searchParams);
  const country = countryCodeSchema.safeParse(params.get("country"));
  if (!country.success) redirect("/");

  // Anything missing or invalid is simply left for the user to fill in.
  const date = (key: string) => {
    const value = params.get(key) ?? "";
    return ISO_DATE.test(value) ? value : "";
  };
  const adults = adultsSchema.safeParse(Number(params.get("adults")));
  const currency = currencySchema.safeParse(params.get("currency"));

  return (
    <SuggestScreen
      countryCode={country.data}
      countryName={countryName(country.data)}
      canSuggest={buildCandidates(country.data, placeEntries).length >= 2}
      initial={{
        arrive: date("start"),
        leave: date("end"),
        adults: adults.success ? adults.data : DEFAULT_ADULTS,
        currency: currency.success ? currency.data : DEFAULT_CURRENCY,
      }}
    />
  );
}
