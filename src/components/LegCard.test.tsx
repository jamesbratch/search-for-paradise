import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildLeg, NO_TRANSPORT } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { parseTimetable } from "@/lib/timetable/parse";
import { transportFor } from "@/lib/transport";
import { LegCardView, notMatchedText, TIMETABLE_NONE, TIMETABLE_NOTE, TIMETABLE_UNAVAILABLE, TYPICAL_LABEL } from "./LegCardView";

const SAMPLE = readFileSync(
  new URL("../lib/timetable/fixtures/timetable-sample.html", import.meta.url),
  "utf8",
);
const timetable = parseTimetable(SAMPLE, { fromSlugs: ["sunny-bay"], toSlugs: ["palm-island"] })!;

const leg = (fromId: string, toId: string, withTransport = true) =>
  buildLeg({
    from: getPlace(fromId)!,
    to: getPlace(toId)!,
    fromTransport: withTransport ? transportFor(fromId) : NO_TRANSPORT,
    toTransport: withTransport ? transportFor(toId) : NO_TRANSPORT,
    date: "2027-01-05",
    today: "2026-12-21",
  });

const render = (...args: Parameters<typeof leg>) => renderToStaticMarkup(<LegCardView leg={leg(...args)} />);

describe("LegCardView", () => {
  it("offers 12Go's search form only when there is no typical timetable", () => {
    const button = "Search this leg on 12Go";
    const view = (props: Partial<Parameters<typeof LegCardView>[0]>) =>
      renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} {...props} />);
    expect(view({ gap: "unavailable" })).toContain(button);
    expect(view({ gap: "none" })).toContain(button);
    // No slug at one end: the server says "none", and the card still offers the form.
    expect(renderToStaticMarkup(<LegCardView leg={leg("area-kuta-lombok", "area-gili-trawangan")} gap="none" />)).toContain(button);
    expect(view({ gap: "unavailable", checking: true })).not.toContain(button);
    expect(view({})).not.toContain(button);
    expect(view({ timetable: parseTimetable(SAMPLE), gap: null })).not.toContain(button);
    // Nothing from 12Go's form is on the page before the tap.
    expect(view({ gap: "none" })).not.toContain("trainbusferry");
    expect(view({ gap: "none" })).not.toContain("<iframe");
    // The deep link stays where both slugs are known.
    expect(view({ gap: "unavailable" })).toContain('href="https://12go.asia/en/travel/koh-lipe/koh-lanta');
  });

  it("says so when 12Go's timetable can't be had (blocked, timeout, error), never silently", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} gap="unavailable" />);
    expect(TIMETABLE_UNAVAILABLE).toBe("Typical times unavailable right now: check 12Go for live times.");
    expect(html).toContain(TIMETABLE_UNAVAILABLE);
    expect(html).toContain('role="status"');
    // The route link stays, so the traveller can check live times.
    expect(html).toContain('href="https://12go.asia/en/travel/koh-lipe/koh-lanta');
    expect(html).not.toContain(TYPICAL_LABEL);
  });

  it("says 'checking', not 'unavailable', while still asking", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} gap="unavailable" checking />);
    expect(html).toContain("Checking 12Go…");
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
  });

  it("says when 12Go has no typical times for a linked leg", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lanta", "krabi-ao-nang")} gap="none" />);
    expect(html).toContain(TIMETABLE_NONE);
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
  });

  it("says 'no typical times' only when 12Go knows both ends", () => {
    const both = buildLeg({
      from: getPlace("koh-lanta")!,
      to: getPlace("krabi-ao-nang")!,
      fromTransport: { airport: null, twelveGoSlug: "koh-lanta" },
      toTransport: { airport: null, twelveGoSlug: "ao-nang" },
      date: "2027-01-05",
      today: null,
    });
    expect(both.unmatched).toEqual([]);
    const html = renderToStaticMarkup(<LegCardView leg={both} gap="none" />);
    expect(html).toContain(TIMETABLE_NONE);
    expect(html).not.toContain("haven&#x27;t matched");
  });

  it("says which place isn't matched to 12Go yet, never 'no typical times'", () => {
    const samui = getPlace("agoda-17198")!;
    const phangan = getPlace("agoda-17402")!;
    const oneEnd = buildLeg({
      from: samui,
      to: phangan,
      fromTransport: { airport: null, twelveGoSlug: "koh-samui" },
      toTransport: NO_TRANSPORT,
      date: "2027-01-05",
      today: null,
    });
    expect(notMatchedText(oneEnd.unmatched)).toBe(`We haven't matched ${phangan.name} to 12Go yet: search this leg below.`);
    const html = renderToStaticMarkup(<LegCardView leg={oneEnd} gap="none" />);
    expect(html).toContain(`We haven&#x27;t matched ${phangan.name} to 12Go yet: search this leg below.`);
    expect(html).not.toContain(TIMETABLE_NONE);
    expect(html).toContain("Search this leg on 12Go");

    const neither = buildLeg({ from: samui, to: phangan, fromTransport: NO_TRANSPORT, toTransport: NO_TRANSPORT, date: "2027-01-05", today: null });
    expect(renderToStaticMarkup(<LegCardView leg={neither} gap="none" />)).toContain(
      `We haven&#x27;t matched ${samui.name} and ${phangan.name} to 12Go yet: search this leg below.`,
    );
  });

  it("shows neither message once the timetable is there", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={parseTimetable(SAMPLE)} />);
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
    expect(html).not.toContain(TIMETABLE_NONE);
  });

  it("says it is checking 12Go while the timetable loads", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} checking />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Checking 12Go…");
  });

  it("shows the flight, airports and the 12Go route link for a flight leg", () => {
    const html = render("agoda-1622", "area-el-nido");
    expect(html).toContain("Usually by flight");
    expect(html).toContain("(rough guide)");
    expect(html).toContain("Nearest airports: Ninoy Aquino (MNL) and El Nido (ENI)");
    expect(html).toContain("Direct flights may not exist; check routes on 12Go.");
    expect(html).toContain("See times &amp; book on 12Go");
    expect(html).toContain(
      'href="https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&amp;z=17995494&amp;sub_id=sfp-deeplink"',
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
  });

  it("names the nearest airports without implying a route between them", () => {
    const html = render("area-el-nido", "area-panglao");
    expect(html).toContain("✈ </span>Nearest airports: El Nido (ENI) and Bohol-Panglao (TAG)");
    expect(html).toMatch(/<p class="text-slate-600">Direct flights may not exist; check routes on 12Go\.<\/p>/);
    expect(html).not.toContain("→");
    expect(html).not.toContain("ENI to TAG");
    expect(html).not.toContain("Airport to");
  });

  it("shows distance and rough guide only when 12Go knows neither place", () => {
    const html = render("agoda-1622", "area-el-nido", false);
    expect(html).toContain("Long journey: check options");
    expect(html).not.toContain("✈");
    expect(html).not.toContain("12Go");
    expect(html).not.toContain("<a ");

    // Canggu and Uluwatu were both "bali" on 12Go; neither has a slug now.
    const withinBali = render("area-canggu", "area-uluwatu");
    expect(withinBali).toContain("(rough guide)");
    expect(withinBali).not.toContain("12go.asia");
  });

  it("never names a parent island or another place as the destination", () => {
    const html = render("area-ubud", "area-canggu");
    expect(html).toContain("Search 12Go for trips from Ubud");
    expect(html).not.toMatch(/via |from Bali|\/bali/);
  });

  it("states no times or prices of its own without a timetable", () => {
    const html = render("phuket", "koh-phi-phi");
    expect(html).toContain("Usually ferry, boat, bus or van");
    expect(html).not.toMatch(/\d+\s*(h|hr|hours?|min)\b|[$฿£€]/);
    expect(html).not.toContain("Typical timetable");
  });

  it("searches 12Go when a slug is not known, never guessing one", () => {
    const html = renderToStaticMarkup(
      <LegCardView
        leg={buildLeg({
          from: getPlace("phuket")!,
          to: getPlace("koh-phi-phi")!,
          fromTransport: transportFor("phuket"),
          toTransport: NO_TRANSPORT,
          date: "2027-01-05",
          today: "2026-12-21",
        })}
      />,
    )
    expect(html).toContain('data-link-source="search"');
    expect(html).toContain('href="https://12go.asia/en/?z=17995494&amp;sub_id=sfp-deeplink"');
    expect(html).not.toContain("/travel/");
  });

  it("adds a summary and a collapsed 'Typical timetable' expander", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />);
    expect(html).toContain("⛴ Ferry · US$12–1051 · 45 min–1 day 2 h 5 min");
    expect(html).toContain("🚕 Taxi · US$300–450 · 3 h");
    expect(html).not.toContain("Checking 12Go");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Typical timetable");
    expect(html).not.toContain(TIMETABLE_NOTE);
    // "live" only ever appears as "not live" and "check live times on 12Go".
    expect(html).not.toMatch(/(?<!not )\blive\b(?! times)/i);
  });

  it("labels the transport lines as typical prices from 12Go, not live", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />);
    expect(html).toContain(TYPICAL_LABEL);
    expect(TYPICAL_LABEL).toBe("Typical prices from 12Go · not live");
    // Above the lines it describes.
    expect(html.indexOf(TYPICAL_LABEL)).toBeLessThan(html.indexOf("⛴ Ferry"));
    // Not shown without a timetable.
    expect(render("phuket", "koh-phi-phi")).not.toContain(TYPICAL_LABEL);
  });

  it("lists the rows when expanded, labelled as typical, never as live", () => {
    const html = renderToStaticMarkup(
      <LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={timetable} expanded today="2026-12-21" />,
    );
    expect(html).toContain(TIMETABLE_NOTE);
    expect(html).toContain("Speedboat &amp; Van");
    expect(html).toContain("06:30, 07:05, 14:00");
    expect(html).toContain("US$12–1051");
    expect(html).toContain("45 min–1 day 2 h 5 min");
    expect(html).not.toMatch(/[^S]\$\d/); // every price says US$
    expect(html).toContain(
      'href="https://12go.asia/en/travel/harbour-town/palm-island?z=17995494&amp;curr=USD&amp;date=2027-01-05"',
    );
    // "live" only ever appears in "not live" and "check live times on 12Go".
    expect(html.match(/live/gi)).toHaveLength(2);
  });
});

describe("LegCardView: Kuta (Lombok) to Gili Trawangan", () => {
  const kutaGili = (toSlug: string | null) =>
    buildLeg({
      from: getPlace("area-kuta-lombok")!,
      to: getPlace("area-gili-trawangan")!,
      fromTransport: transportFor("area-kuta-lombok"),
      toTransport: { ...transportFor("area-gili-trawangan"), twelveGoSlug: toSlug },
      date: "2027-01-05",
      today: "2026-12-21",
    });

  it("has no 12Go slug for either place on file, so shows the rough guide only", () => {
    expect(transportFor("area-kuta-lombok").twelveGoSlug).toBeNull();
    expect(transportFor("area-gili-trawangan").twelveGoSlug).toBeNull();
    const html = renderToStaticMarkup(<LegCardView leg={kutaGili(null)} checking />);
    expect(html).toContain("(rough guide)");
    expect(html).toContain("Checking 12Go…");
    expect(html).not.toContain("<a ");
  });

  it("shows the one-end link while still checking, once Gili Trawangan's slug is known", () => {
    const html = renderToStaticMarkup(<LegCardView leg={kutaGili("gili-trawangan")} checking />);
    expect(html).toContain("Checking 12Go…");
    expect(html).toContain("Search 12Go for trips to Gili Trawangan");
    expect(html).toContain('href="https://12go.asia/en/?z=17995494&amp;sub_id=sfp-deeplink"');
  });
});
