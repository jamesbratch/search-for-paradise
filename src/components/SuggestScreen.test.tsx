import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getPlace } from "@/lib/place-index";
import type { SuggestError } from "@/lib/suggest/errors";
import type { SuggestedRoute } from "@/lib/suggest/service";
import { ERRORS, OptionCard, refreshRequest, routeFacts, SuggestResults } from "./SuggestScreen";

const route = (title: string, ids: [string, number][]): SuggestedRoute => ({
  title,
  chips: ["Snorkelling", "Quiet beaches"],
  summary: "Reefs and calm bays for a slow diving trip.",
  seasonNote: null,
  stops: ids.map(([id, nights]) => ({ place: getPlace(id)!, nights })),
});
const HOPPER = route("Island hopper", [["phuket", 4], ["koh-phi-phi", 5], ["koh-lanta", 5]]);
const EASY = route("Slow and easy", [["koh-lanta", 7], ["koh-lipe", 7]]);
const values = { arrive: "2027-02-01", leave: "2027-02-15", adults: 2, currency: "USD" as const };
const REQUEST = { countryCode: "TH", startDate: "2027-02-01", endDate: "2027-02-15", interests: ["diving"], pace: "relaxed" };

describe("error messages", () => {
  it('say "try again" only for failures that may pass', () => {
    const saysTryAgain = (kind: SuggestError) => /try again/i.test(ERRORS[kind]);
    expect((["busy", "failed", "unavailable", "too-few-places"] as const).map(saysTryAgain)).toEqual([true, true, false, false]);
  });

  it("says when ideas are back once the day's allocation is used up", () => {
    expect(ERRORS.resting).toBe("Ideas are resting until tomorrow — try again after midnight UTC.");
  });
});

describe("route option card", () => {
  const html = renderToStaticMarkup(<OptionCard option={HOPPER} values={values} />);

  it("shows the theme, stops and nights, chips and why it fits", () => {
    expect(html).toContain("Island hopper");
    expect(routeFacts(HOPPER)).toBe("3 stops · 14 nights");
    expect(html).toContain("3 stops · 14 nights");
    expect(html).toContain("Snorkelling");
    expect(html).toContain("Quiet beaches");
    expect(html).toContain("Why this fits: </span>Reefs and calm bays for a slow diving trip.");
  });

  it("labels the AI's text as an AI suggestion", () => {
    expect(html).toContain("AI suggestion");
  });

  it("has a mini map, the stops in order and a 44px 'Use this route' link", () => {
    expect(html).toContain("Loading map…"); // the map itself starts in the browser
    expect(html.indexOf("Phuket")).toBeLessThan(html.indexOf("Koh Lanta"));
    expect(html).toMatch(/<a [^>]*class="[^"]*\bh-11\b[^"]*"[^>]*>Use this route<\/a>/);
    expect(html).toContain("stops=phuket:4,koh-phi-phi:5,koh-lanta:5");
  });

  it("never shows prices or times", () => {
    expect(html).not.toMatch(/[$฿€£]|\b\d+\s*(h|hrs?|hours?|min)\b/);
  });
});

describe("Show different ideas", () => {
  const results = { key: "k", generatedBy: "Test AI", options: [HOPPER, EASY], values };
  const render = (refreshesLeft: number) =>
    renderToStaticMarkup(
      <SuggestResults countryName="Thailand" results={results} onBack={() => {}} refreshesLeft={refreshesLeft} onRefresh={async () => null} />,
    );

  it("stacks the cards in one column on phones, two on wide screens", () => {
    expect(render(3)).toContain('class="grid grid-cols-1 gap-3 md:grid-cols-2"');
  });

  it("asks for refresh 1, 2 and 3 with every route shown so far, then no more", () => {
    const first = refreshRequest(REQUEST, 0, [[HOPPER]]);
    expect(first).toMatchObject({ ...REQUEST, refresh: 1, avoid: [["phuket", "koh-phi-phi", "koh-lanta"]] });
    expect(refreshRequest(REQUEST, 2, [[HOPPER], [EASY]])).toMatchObject({
      refresh: 3,
      avoid: [["phuket", "koh-phi-phi", "koh-lanta"], ["koh-lanta", "koh-lipe"]],
    });
    expect(refreshRequest(REQUEST, 3, [[HOPPER]])).toBeNull();
  });

  it("offers the button with how many sets are left, and disables it when none are", () => {
    expect(render(3)).toMatch(/<button[^>]*class="h-11[^"]*"[^>]*>Show different ideas<\/button>/);
    expect(render(3)).toContain("3 more sets of ideas this visit");
    expect(render(1)).toContain("1 more set of ideas this visit");
    const used = render(0);
    expect(used).toMatch(/<button[^>]*disabled=""[^>]*>Show different ideas<\/button>/);
    expect(used).toContain("That’s all the new ideas for this visit.");
  });
});
