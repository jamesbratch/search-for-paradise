import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildLeg, NO_TRANSPORT } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { parseTimetable } from "@/lib/timetable/parse";
import { transportFor } from "@/lib/transport";
import { LegCardView, TIMETABLE_NOTE } from "./LegCardView";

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
  it("says it is checking 12Go while the timetable loads", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} checking />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Checking 12Go…");
  });

  it("shows the flight, airports and the 12Go route link for a flight leg", () => {
    const html = render("agoda-1622", "area-el-nido");
    expect(html).toContain("Usually by flight");
    expect(html).toContain("(rough guide)");
    expect(html).toContain("MNL → ENI");
    expect(html).toContain("Ninoy Aquino International Airport");
    expect(html).toContain("See times &amp; book on 12Go");
    expect(html).toContain(
      'href="https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&amp;z=17995494"',
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
  });

  it("shows no flight line and searches 12Go for a leg without airports", () => {
    const html = render("agoda-1622", "area-el-nido", false);
    expect(html).toContain("Long journey: check options");
    expect(html).not.toContain("✈");
    expect(html).toContain("Search on 12Go");
    expect(html).toContain('href="https://12go.asia/en/?z=17995494"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
  });

  it("names the place 12Go's ticket goes to when it is not the stop itself", () => {
    const toGili = render("agoda-16842", "area-gili-islands");
    expect(toGili).toContain("See times &amp; book on 12Go");
    expect(toGili).toContain("· via Gili Trawangan");
    expect(toGili).toContain("/travel/lombok/gili-trawangan");

    // Ubud → Canggu: Canggu is Bali on 12Go.
    expect(render("area-ubud", "area-canggu")).toContain("· via Bali");
    // Canggu → Uluwatu: both are Bali on 12Go, so there is no route page.
    const withinBali = render("area-canggu", "area-uluwatu");
    expect(withinBali).toContain("Search on 12Go");
    expect(withinBali).toContain("· 12Go lists both as Bali");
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
    expect(html).toContain('href="https://12go.asia/en/?z=17995494"');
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
    expect(html).not.toMatch(/\blive\b(?! times)/i);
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
    // "live" only ever appears in "check live times on 12Go".
    expect(html.match(/live/gi)).toHaveLength(1);
  });
});
