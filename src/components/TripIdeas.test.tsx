import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getPlace } from "@/lib/place-index";
import type { Understood } from "@/lib/suggest/describe";
import { IDEA_ERRORS, IdeaList, ideasRequest, UnderstoodForm } from "./TripIdeas";

const siargao = getPlace("agoda-18041")!;
const camiguin = getPlace("agoda-105961")!;
const NOTHING: Understood = { anchors: [], unclear: [], notCovered: [], countryCode: null, days: null, month: null, interests: [] };

describe("trip ideas", () => {
  it("shows what was understood as parts to change, and what isn't covered", () => {
    const html = renderToStaticMarkup(
      <UnderstoodForm
        value={{ ...NOTHING, anchors: [siargao], notCovered: ["Tokyo"], days: 10, interests: [["surf"]] }}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Here’s what I understood");
    expect(html).toContain('aria-label="Remove Siargao Island"');
    expect(html).toContain('aria-label="Remove Surf"');
    // One interest is still a chip, with the other nine to add.
    expect(html).toContain('aria-label="Add an interest"');
    expect(html).toContain("Quiet beaches</option>");
    expect(html).not.toContain("Luxury");
    expect(html).toContain('selected="">10 days');
    expect(html).toContain("Not covered yet:</span> Tokyo");
  });

  it("shows a phrase's tags as a chip each", () => {
    const html = renderToStaticMarkup(<UnderstoodForm value={{ ...NOTHING, interests: [["quiet-beaches", "nature-waterfalls"], ["nature-waterfalls"]] }} onChange={() => {}} />);
    expect(html.match(/aria-label="Remove [^"]*"/g)).toEqual(['aria-label="Remove Quiet beaches"', 'aria-label="Remove Nature &amp; waterfalls"']);
  });

  it("labels only the AI's words as an AI suggestion", () => {
    const from = { name: "Siargao Island", km: 160, how: "Usually ferry, boat, bus or van" };
    const list = (reason: string | null, close?: true) =>
      renderToStaticMarkup(<IdeaList ideas={[{ place: camiguin, reason, from, matches: ["hiking"], ...(close && { close }) }]} generatedBy="Test AI" chosenIds={[]} onAdd={() => {}} />);
    expect(list("Volcanoes.")).toContain("AI suggestion</span>Volcanoes.");
    expect(list(null)).not.toContain("AI suggestion</span>");
    expect(list(null)).toContain("Known for: Hiking");
    expect(list(null)).not.toContain("Close match");
    expect(list("Volcanoes.", true)).toContain("Close match");
    expect(list(null)).toContain("160 km from Siargao Island · Usually ferry, boat, bus or van");
  });

  it("asks for nothing without a place or a country", () => {
    expect(ideasRequest(NOTHING)).toBeNull();
    expect(ideasRequest({ ...NOTHING, anchors: [siargao] })?.anchorIds).toEqual(["agoda-18041"]);
    expect(IDEA_ERRORS.failed).toMatch(/try again/i);
    expect(IDEA_ERRORS.unavailable).not.toMatch(/try again/i);
  });
});
