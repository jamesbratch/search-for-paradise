// Klook affiliate links for "Things to do". Plain functions, safe for the browser.
// Links only: no Klook widget or script, and no Klook content is stored or copied.

export const KLOOK_AID = "111906";
export const KLOOK_REL = "sponsored noopener noreferrer";
export const KLOOK_DISCLOSURE =
  "Affiliate link: we may earn a commission at no extra cost to you.";

/**
 * A place's Klook destination, from data/klook-destinations.json. Ids come from
 * klook.com URLs found by web search (`sourceUrl`), never guessed: "c" ids are
 * Klook cities, "p" ids Klook places (a beach, an island).
 */
export type KlookDestination = {
  placeId: string;
  klookId: number;
  kind: "city" | "place";
  slug: string;
  sourceUrl: string;
  /**
   * What the link names when the page is not the place's own: each Gili island
   * links to the Gili Islands page, "Things to do in the Gili Islands on Klook".
   */
  linkName?: string;
};

/** Always www.klook.com: s.klook.com links are not tracked. */
const KLOOK = "https://www.klook.com";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * "https://www.klook.com/destination/c7-phuket/1-things-to-do/?aid=111906", or
 * null if the id or slug could not make a valid address.
 */
export function klookDestinationUrl({
  kind,
  klookId,
  slug,
}: Pick<KlookDestination, "kind" | "klookId" | "slug">): string | null {
  if (!Number.isSafeInteger(klookId) || klookId <= 0 || !SLUG.test(slug)) return null;
  const prefix = kind === "city" ? "c" : "p";
  const url = new URL(`${KLOOK}/destination/${prefix}${klookId}-${slug}/1-things-to-do/`);
  url.searchParams.set("aid", KLOOK_AID);
  return url.toString();
}

/** Klook's search for a place: brackets dropped, so "Kuta (Lombok)" searches "Kuta Lombok". */
export function klookSearchUrl(placeName: string): string {
  const url = new URL(`${KLOOK}/search/result/`);
  url.searchParams.set("query", placeName.replace(/[()]/g, " ").replace(/\s+/g, " ").trim());
  url.searchParams.set("aid", KLOOK_AID);
  return url.toString();
}

export type KlookLink = { href: string; source: "destination" | "search" };

/** The destination page when the place has a usable Klook id, else Klook's search. */
export function klookLink(placeName: string, destination?: KlookDestination): KlookLink {
  const href = destination && klookDestinationUrl(destination);
  return href
    ? { href, source: "destination" }
    : { href: klookSearchUrl(placeName), source: "search" };
}
