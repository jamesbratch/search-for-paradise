import { expect, it } from "vitest";
import { nightsStatus, removeStop } from "../trip-logic";
import type { PlannedTrip } from "../types";
import { tripFacts } from "./trip-facts";

it("a card's nights are its stops' own: after a 4-night stop goes, 10 of 14, and the trip page says 4 are left", () => {
  const stops = [["area-ubud", 4], ["area-sanur", 3], ["area-kuta-lombok", 4], ["area-gili-trawangan", 3]].map(([destinationId, nights], order) => ({ destinationId: destinationId as string, nights: nights as number, order }));
  const trip = { countryCode: "ID", adults: 2, startDate: "2027-03-01", endDate: "2027-03-15", stops } as unknown as PlannedTrip;
  expect(tripFacts(trip)).toMatchObject({ nights: 14, stopCount: 4, countries: [{ code: "ID", name: "Indonesia" }] });
  const shorter = { ...trip, stops: removeStop(stops, "area-kuta-lombok") };
  // No other stop takes the nights over.
  expect(shorter.stops.map((s) => s.nights)).toEqual([4, 3, 3]);
  expect(tripFacts(shorter)).toMatchObject({ nights: 10, stopCount: 3, startDate: "2027-03-01", endDate: "2027-03-15" });
  expect(nightsStatus(shorter)).toEqual({ status: "under", nights: 4 });
});
