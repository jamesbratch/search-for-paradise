import raw from "../data/leg-links.json";

// 12Go's own links for single legs, made by hand in their dashboard's "Deep links"
// constructor (docs/12go-official-widgets.md) and kept in src/data/leg-links.json, one way
// each, without a date: [{ "from": "agoda-9395", "to": "agoda-…", "url": "https://12go.asia/en/travel/…" }].
// Never one put together here from a place's name. leg-links.test.ts checks the file.

export type LegLink = { from: string; to: string; url: string };

/** The hand-made link for a leg on its day (YYYY-MM-DD), or null: most legs have none. */
export function legLink(from: string, to: string, date: string, links: LegLink[] = raw): string | null {
  const link = links.find((l) => l.from === from && l.to === to);
  return link ? `${link.url}&date=${date}` : null;
}
