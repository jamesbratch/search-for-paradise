import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildLeg, NO_TRANSPORT } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { transportFor } from "@/lib/transport";
import { LegCard } from "./LegCard";

const render = (fromId: string, toId: string, withTransport = true) =>
  renderToStaticMarkup(
    <LegCard
      leg={buildLeg({
        from: getPlace(fromId)!,
        to: getPlace(toId)!,
        fromTransport: withTransport ? transportFor(fromId) : NO_TRANSPORT,
        toTransport: withTransport ? transportFor(toId) : NO_TRANSPORT,
        date: "2027-01-05",
        today: "2026-12-21",
      })}
    />,
  );

describe("LegCard", () => {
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

  it("never states times or prices of its own", () => {
    const html = render("phuket", "koh-phi-phi");
    expect(html).toContain("Usually ferry, boat, bus or van");
    expect(html).not.toMatch(/\d+\s*(h|hr|hours?|min)\b|[$฿£€]/);
  });
});
