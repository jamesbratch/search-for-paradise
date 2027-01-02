import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { NightsBadge } from "./NightsBadge";

it("says when the stops' nights don't fill the dates, or pass them", () => {
  expect(renderToStaticMarkup(<NightsBadge status={{ status: "under", nights: 4 }} />)).toContain("4 nights left to assign");
  expect(renderToStaticMarkup(<NightsBadge status={{ status: "over", nights: 1 }} />)).toContain("1 night too many");
});

it("is a tick or a short chip where there is little room, with the full words read out", () => {
  const small = (status: Parameters<typeof NightsBadge>[0]["status"]) => renderToStaticMarkup(<NightsBadge status={status} small />);
  expect(small({ status: "matches" })).toMatch(/Matches your dates.*<svg/);
  expect(small({ status: "under", nights: 4 })).toMatch(/4 nights left to assign.*aria-hidden="true">4 left/);
  expect(small({ status: "over", nights: 1 })).toMatch(/1 night too many.*aria-hidden="true">1 over/);
});
