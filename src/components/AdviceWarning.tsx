import type { Place } from "@/lib/types";

/** What GOV.UK advises against for a place, in its own terms. */
export const adviceText = ({ level, partly }: NonNullable<Place["advice"]>) =>
  `UK travel advice: advises against ${level === "all" ? "all travel" : "all but essential travel"} ${partly ? "to parts of this area" : "here"}`;

/** The warning on a place that UK travel advice is against, with GOV.UK's page; nothing for any other. */
export function AdviceWarning({ place, className = "" }: { place: Place; className?: string }) {
  if (!place.advice) return null;
  return (
    <p className={`rounded-lg border border-red-300 bg-red-50 px-3 py-1 text-sm text-red-950 ${className}`}>
      <span aria-hidden="true">⚠ </span>
      <span className="font-semibold">{adviceText(place.advice)}.</span>{" "}
      <a href={place.advice.url} target="_blank" rel="noopener noreferrer" className="inline-block py-2 font-semibold underline">
        GOV.UK advice for {place.country}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </p>
  );
}
