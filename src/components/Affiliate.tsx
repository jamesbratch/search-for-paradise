/** On every link that may earn us a commission. The full sentence is AffiliateNote, once a page. */
export function AffiliateTag() {
  return (
    <span className="shrink-0 rounded border border-slate-300 px-1 text-[10px] leading-4 font-normal text-slate-600">
      Affiliate
    </span>
  );
}

export const AFFILIATE_NOTE =
  "Links marked “Affiliate” go to 12Go, Aviasales or Klook: we may earn a commission at no extra cost to you.";

/** At the bottom of the route list. */
export const AffiliateNote = () => <p className="mt-3 text-[11px] leading-4 text-slate-600">{AFFILIATE_NOTE}</p>;
