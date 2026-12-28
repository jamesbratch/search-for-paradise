import { getPlace } from "../place-index";
import { assignedNights } from "../trip-logic";
import type { PlannedTrip } from "../types";

/** What a saved trip's card says. Its nights are the stops', as on the trip page, not the days between the dates. */
export function tripFacts({ startDate, endDate, stops }: PlannedTrip) {
  const places = stops.map((stop) => getPlace(stop.destinationId)!);
  return {
    startDate,
    endDate,
    nights: assignedNights(stops),
    stopCount: places.length,
    countries: [...new Map(places.map((p) => [p.countryCode, { code: p.countryCode, name: p.country }])).values()],
  };
}
