import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { isOwner } from "@/lib/accounts/owner";
import { pageSession } from "@/lib/accounts/page-session";
import { COUNTED, COUNTED_EVENTS } from "@/lib/counts/events";
import type { Totals } from "@/lib/counts/service";
import { platform } from "@/lib/platform";

/** On the 404 that everyone else gets, the title of any other 404. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: isOwner(await pageSession()) ? "Daily totals" : "Page not found", robots: { index: false } };
}

const DAYS = 90;
const number = new Intl.NumberFormat("en-GB");
const dayName = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Private: the daily totals, for whoever is signed in as hello@searchforparadise.com. Linked from nowhere. */
export default async function TotalsPage() {
  if (!isOwner(await pageSession()) || !platform.counts) notFound();
  const { days, all } = await platform.counts.read(DAYS);
  return (
    <>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-2 pb-12">
        <SiteHeader />
        <h1 className="mt-3 text-2xl font-semibold">Daily totals</h1>
        <p className="mt-1 text-sm text-body">
          The last {DAYS} days, in UTC. Your own visits count too. Places added are single places, not those in a suggested route.
          12Go clicks are taps on our own links to 12Go.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="py-2 pr-3 text-left">Day</th>
                {COUNTED_EVENTS.map((event) => (
                  <th key={event} scope="col" className="px-2 py-2">
                    {COUNTED[event]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <Row name="All time" totals={all} strong />
              {days.map(({ day, totals }) => (
                <Row key={day} name={dayName.format(new Date(day))} totals={totals} />
              ))}
            </tbody>
          </table>
        </div>
      </main>
      <SiteFooter width="max-w-5xl" />
    </>
  );
}

const Row = ({ name, totals, strong = false }: { name: string; totals: Totals; strong?: boolean }) => (
  <tr className={`border-b border-line ${strong ? "bg-section font-semibold" : ""}`}>
    <th scope="row" className="py-1.5 pr-3 text-left font-medium">
      {name}
    </th>
    {COUNTED_EVENTS.map((event) => (
      <td key={event} className={`px-2 py-1.5 ${totals[event] ? "" : "text-muted"}`}>
        {number.format(totals[event] ?? 0)}
      </td>
    ))}
  </tr>
);
