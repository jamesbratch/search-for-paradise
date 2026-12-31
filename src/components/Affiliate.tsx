/** Beside a card's one link that may earn us a commission. The full sentence is AffiliateNote, once a page. */
export const AffiliateTag = () => (
  <span className="shrink-0 rounded border border-muted px-1.5 text-sm font-normal text-body">Affiliate</span>
);

export const AFFILIATE_NOTE =
  "Links marked “Affiliate” go to 12Go, Aviasales or Klook: we may earn a commission at no extra cost to you.";

/** Once on a card with several such links, above them. */
export const AFFILIATE_CARD_NOTE = "Affiliate links: we may earn a commission at no extra cost to you.";

/** At the bottom of the route list. */
export const AffiliateNote = () => <p className="mt-4 text-sm text-body">{AFFILIATE_NOTE}</p>;
