import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { NightsBadge } from "./NightsBadge";

it("says when the stops' nights don't fill the dates, or pass them", () => {
  expect(renderToStaticMarkup(<NightsBadge status={{ status: "under", nights: 4 }} />)).toContain("4 nights left to assign");
  expect(renderToStaticMarkup(<NightsBadge status={{ status: "over", nights: 1 }} />)).toContain("1 night too many");
});
