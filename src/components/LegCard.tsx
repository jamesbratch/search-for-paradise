import { LEG_GUIDE_TEXT, type Leg } from "@/lib/legs";

const kmFormat = new Intl.NumberFormat("en-GB");

/**
 * Getting from one stop to the next: a rough guide and a link to 12Go. It sits
 * under the previous stop, whose check-out date is the travel date in the link.
 */
export function LegCard({ leg }: { leg: Leg }) {
  const { from, to, flight, link } = leg;
  const route = `${from.name} to ${to.name}`;
  return (
    <section
      aria-label={`Getting from ${route}`}
      className="my-2 rounded-lg border border-dashed border-slate-300 px-3 pt-1.5 text-xs text-slate-700"
    >
      <p>
        {kmFormat.format(leg.km)} km · {LEG_GUIDE_TEXT[leg.guide]}{" "}
        <span className="text-slate-600">(rough guide)</span>
      </p>
      {flight && (
        <p className="mt-0.5">
          <span className="font-semibold">
            <span aria-hidden="true">✈ </span>
            {flight.from.iata} → {flight.to.iata}
          </span>{" "}
          <span className="text-slate-600">
            · {flight.from.name} to {flight.to.name}
          </span>
        </p>
      )}
      <a
        href={link.href}
        target="_blank"
        rel="sponsored noopener noreferrer"
        className="-mx-3 flex h-11 items-center px-3 text-sm font-semibold text-teal-800 hover:underline"
      >
        {link.label}
        <span aria-hidden="true">&nbsp;↗</span>
        <span className="sr-only">: {route} (opens in a new tab)</span>
      </a>
    </section>
  );
}
