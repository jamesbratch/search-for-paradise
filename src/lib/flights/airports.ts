// Which airports a flight search covers. Plain functions, safe for the browser.

export type FlightAirport = { iata: string; name: string };

/** One way to search a leg's end: a code Travelpayouts takes and the airports it may answer with. */
export type FlightEnd = {
  code: string;
  airports: FlightAirport[];
  /** Further than an airport of the place's own may be: how to get there, "sea" when no road does. */
  far?: Far;
};
export type Far = "road" | "sea";

/**
 * Cities with more than one airport in use, by Travelpayouts' own city codes
 * (api.travelpayouts.com/data/en/airports.json, 26 Dec 2026), of all the airports our
 * places use. Manila is not one: Clark (CRK) is a city of its own there.
 */
const CITY_OF: Record<string, string> = {
  BKK: "BKK",
  DMK: "BKK",
  CGK: "JKT",
  HLP: "JKT",
  KUL: "KUL",
  SZB: "KUL",
  SIN: "SIN",
  XSP: "SIN",
  YIA: "JOG",
  JOG: "JOG",
  BDO: "BDO",
  KJT: "BDO",
};
const cityOf = (iata: string) => CITY_OF[iata] ?? iata;

/**
 * The searches for a place, best first: its own airport with the city's others, then the
 * next nearest airports. `airports` is every airport the place may use, its own first.
 */
export function flightEnds(airports: (FlightAirport & { far?: Far })[]): FlightEnd[] {
  const byCity = new Map<string, FlightAirport[]>();
  const farBy = new Map<string, Far>();
  for (const { iata, name, far } of airports) {
    const city = cityOf(iata);
    byCity.set(city, [...(byCity.get(city) ?? []), { iata, name }]);
    if (far && !farBy.has(city)) farBy.set(city, far);
  }
  // The city's code only when the place may use more than one of its airports.
  return [...byCity].map(([city, list]) => ({
    code: list.length > 1 ? city : list[0].iata,
    airports: list,
    ...(farBy.has(city) && { far: farBy.get(city) }),
  }));
}
