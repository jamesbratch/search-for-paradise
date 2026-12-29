// What we count, as one total a day each. Safe for the browser.

/** In the order of the private page's columns (src/app/totals). */
export const COUNTED = {
  "trip-created": "Trips created",
  "trip-saved": "Trips saved",
  "trip-shared": "Trips shared",
  "place-added": "Places added",
  "click-agoda": "Agoda clicks",
  "click-12go": "12Go clicks",
  "click-klook": "Klook clicks",
  "click-aviasales": "Aviasales clicks",
} as const;
export type CountedEvent = keyof typeof COUNTED;
export const COUNTED_EVENTS = Object.keys(COUNTED) as CountedEvent[];

/** The ones a browser may send. The server counts saving and sharing itself, once each has worked. */
export const FROM_BROWSER: CountedEvent[] = COUNTED_EVENTS.filter((event) => event !== "trip-saved" && event !== "trip-shared");

const PARTNERS: Record<string, CountedEvent> = {
  agoda: "click-agoda",
  "12go": "click-12go",
  klook: "click-klook",
  aviasales: "click-aviasales",
};
const PARTNER_SITES: [site: string, partner: string][] = [
  ["agoda.com", "agoda"],
  ["12go.asia", "12go"],
  ["klook.com", "klook"],
  ["aviasales.com", "aviasales"],
];

/**
 * The partner a link leads to, or null. `source` is the link's data-link-source, for
 * Aviasales links that go through Travelpayouts' own addresses.
 */
export function partnerClick(href: string, source?: string): CountedEvent | null {
  if (source && Object.hasOwn(PARTNERS, source)) return PARTNERS[source];
  if (!URL.canParse(href)) return null;
  const { hostname } = new URL(href);
  const partner = PARTNER_SITES.find(([site]) => hostname === site || hostname.endsWith(`.${site}`))?.[1];
  return partner ? PARTNERS[partner] : null;
}
