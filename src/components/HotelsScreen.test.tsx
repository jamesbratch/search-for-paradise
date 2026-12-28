import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { getPlace } from "@/lib/place-index";
import type { PlannedTrip } from "@/lib/types";
import { HotelsScreen } from "./HotelsScreen";

vi.mock("next/dynamic", () => ({ default: () => () => null }));

it("says nothing under a stop's title about what we haven't checked", () => {
  const place = getPlace("agoda-17198")!;
  expect(place.coverage).toBe("map-hotels");
  const trip = { countryCode: "TH", adults: 2, currency: "USD", startDate: "2027-03-01", endDate: "2027-03-04", stops: [{ destinationId: place.id, order: 0, nights: 3 }] } as unknown as PlannedTrip;
  const html = renderToStaticMarkup(<HotelsScreen trip={trip} stopNumber={1} place={place} cid="1" />);
  expect(html).toContain("Hotels in Koh Samui");
  expect(html).not.toMatch(/transport details|not checked/i);
});
