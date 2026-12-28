import { distanceKm } from "../geo";
import { crossesWater } from "../islands";
import { isPlausibleAverage } from "../roads/speed";
import type { Place } from "../types";
import { rowMode, type Timetable, type TransportType } from "./types";

const DRIVEN: TransportType[] = ["bus", "van", "taxi"];

/**
 * The timetable without the durations no drive could manage: 12Go lists a van of 15 to 25
 * minutes from Ubud to Sanur, 21 km apart in a straight line. The road is longer still, so a
 * time that is too fast for that line is too fast for certain. The whole range goes, as its other
 * end is no more to be trusted; prices are never touched. Boats, trains and flights keep
 * theirs: the caps are for roads. So do 12Go's other routes, which leave from places
 * whose distance we don't know.
 */
export function withoutImpossibleDrives(timetable: Timetable, from: Place, to: Place): Timetable {
  const km = distanceKm(from, to);
  const byBoat = crossesWater(from, to);
  const [own, ...others] = timetable.routes;
  if (!own) return timetable;
  const rows = own.rows.map((row) =>
    row.durationMinutes &&
    DRIVEN.includes(row.type) &&
    !rowMode(row, byBoat).boat &&
    !isPlausibleAverage({ from, to }, km, row.durationMinutes.min)
      ? { ...row, durationMinutes: null }
      : row,
  );
  return { routes: [{ ...own, rows }, ...others] };
}
