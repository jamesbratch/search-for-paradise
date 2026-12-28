import type { CountryCode, Place } from "../types";

/**
 * The fastest average, in km/h, a drive time may work out at and still be shown.
 * openrouteservice takes many small and mountain roads faster than anyone drives them.
 */
export const MAX_AVERAGE_KMH: Record<CountryCode, number> = {
  TH: 85, MY: 85, SG: 85,
  VN: 65, KH: 65,
  ID: 55, PH: 55, LA: 55, MM: 55, TL: 55, BN: 55,
};

export type RoadEnds = Record<"from" | "to", Pick<Place, "countryCode">>;

/** Across a border, the lower of the two countries' caps. */
const capFor = ({ from, to }: RoadEnds) => Math.min(MAX_AVERAGE_KMH[from.countryCode], MAX_AVERAGE_KMH[to.countryCode]);

export function isPlausibleDrive(ends: RoadEnds, road: { metres: number; seconds: number }): boolean {
  // Multiplied out, so that exactly the cap isn't rounded past it.
  return road.metres * 3600 <= capFor(ends) * 1000 * road.seconds;
}

/** The same, for a time that came from elsewhere. */
export const isPlausibleAverage = (ends: RoadEnds, km: number, minutes: number) => km * 60 <= capFor(ends) * minutes;
