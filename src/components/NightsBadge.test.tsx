import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { NightsStatus } from "@/lib/trip-logic";
import { NightsBadge, NightsNote } from "./NightsBadge";

const text = (element: React.ReactNode) => renderToStaticMarkup(element).replace(/<[^>]*>/g, "");
const badge = (status: NightsStatus) => text(<NightsBadge status={status} isOpen={false} onToggle={() => {}} />);

it("warns when the stops' nights don't fill the dates, or pass them, and says nothing when they match", () => {
  expect(badge({ status: "under", nights: 2 })).toBe("2 nights short");
  expect(badge({ status: "over", nights: 1 })).toBe("1 night too many");
  expect(badge({ status: "matches" })).toBe("");
});

it("explains with both numbers", () => {
  expect(text(<NightsNote status={{ status: "under", nights: 2 }} assigned={26} />)).toBe(
    "Your dates have 28 nights, but your stops add up to 26. Add 2 nights with the + on a stop, or tap Edit to change your dates.",
  );
  expect(text(<NightsNote status={{ status: "over", nights: 1 }} assigned={29} />)).toContain("Your dates have 28 nights, but your stops add up to 29. Take off 1 night with the −");
  expect(text(<NightsNote status={{ status: "matches" }} assigned={28} />)).toBe("");
});
