// SERVER ONLY. Stops that are much the same place to stay, for the AI's routes and our own.

import { distanceKm } from "../geo";
import { needsBoat } from "../islands";
import { regionOf } from "../regions";
import { transportFor } from "../transport";
import type { Place } from "../types";
import { meets } from "./interest-tags";
import type { Interest } from "./options";
import { tagsOf } from "./place-tags";
import type { Tag } from "./tags";

/** Two stops within this of each other in a straight line, with no boat between them, are one stay. */
export const NEAR_KM = 20;
/** With this many hotels, and tags of its own, a place is a full area: two of them stay two stops. */
export const FULL_AREA_HOTELS = 50;
/** A stay this long in a city goes to a beach or resort place near it, where our list has one. */
export const LONG_STAY_NIGHTS = 4;

type Option = { place: Place; hotelCount: number };
type Stop = { place: Place; nights: number };

/** An area is part of its city, so both show the same hotels: Pacifico and Siargao, Railay and Krabi. */
const isPart = (area: Place, city: Place) => area.kind === "area" && city.kind !== "area" && area.parentAgodaCityId === city.agodaCityId;

const isNear = (a: Place, b: Place) =>
  distanceKm(a, b) <= NEAR_KM && !needsBoat(a, b) && transportFor(a.id).landmass === transportFor(b.id).landmass;

const isFullArea = ({ place, hotelCount }: Option) => !regionOf(place.id) && hotelCount >= FULL_AREA_HOTELS && tagsOf(place.id).length > 0;

/** Whether a route should have only one of them. Seminyak and Uluwatu are near, but each a stay of its own. */
export const isSameStay = (a: Option, b: Option) =>
  a.place.id === b.place.id ||
  isPart(a.place, b.place) ||
  isPart(b.place, a.place) ||
  (isNear(a.place, b.place) && !(isFullArea(a) && isFullArea(b)));

const hasAny = (place: Place, tags: Tag[]) => tagsOf(place.id).some((tag) => tags.includes(tag));
const isResort = (place: Place) => hasAny(place, ["beaches", "quiet-beaches"]);
/** Neither by the sea nor in nature: Cebu City, Tagbilaran. */
const isCity = (place: Place) => !hasAny(place, ["beaches", "quiet-beaches", "diving-snorkelling", "surf", "nature-waterfalls", "hiking"]);

/** A beach or resort place goes before a city, unless the city meets more of the interests. */
const isBetterThanCity = (resort: Place, city: Place, interests: Interest[]) =>
  isResort(resort) && isCity(city) && meets(resort.id, interests).length >= meets(city.id, interests).length;

/** Of two that are the same stay, the one to keep: else the one with more hotels, and never "all of Bali". */
function keep(a: Option, b: Option, interests: Interest[]): Option {
  if (regionOf(a.place.id)) return b;
  if (regionOf(b.place.id)) return a;
  if (isBetterThanCity(a.place, b.place, interests)) return a;
  if (isBetterThanCity(b.place, a.place, interests)) return b;
  return b.hotelCount > a.hotelCount ? b : a;
}

const suitsInstead = (resort: Place, city: Place, interests: Interest[]) =>
  resort.id !== city.id && !regionOf(resort.id) && isNear(resort, city) && isBetterThanCity(resort, city, interests);

/** The beach or resort place to use in a city's place, if there is one near it: the one with most hotels. */
export const resortFor = (city: Place, list: Option[], interests: Interest[]): Place | undefined =>
  list
    .filter(({ place }) => suitsInstead(place, city, interests))
    .toSorted((a, b) => b.hotelCount - a.hotelCount)[0]?.place;

/** Joins the nearest two again and again, until no two are the same stay. Their nights are added together. */
function joinNear(stops: Stop[], countOf: Map<string, number>, interests: Interest[]): Stop[] {
  const option = ({ place }: Stop) => ({ place, hotelCount: countOf.get(place.id) ?? 0 });
  let left = stops;
  for (;;) {
    const [pair] = left
      .flatMap((a, i) => left.slice(i + 1).filter((b) => isSameStay(option(a), option(b))).map((b) => ({ a, b, km: distanceKm(a.place, b.place) })))
      .toSorted((x, y) => x.km - y.km);
    if (!pair) return left;
    const { a, b } = pair;
    const joined = { place: keep(option(a), option(b), interests).place, nights: a.nights + b.nights };
    left = left.filter((s) => s !== b).map((s) => (s === a ? joined : s));
  }
}

/**
 * Long stays in a city go to the coast near it. Where a beach place there is already a stop,
 * the two stay apart and it only takes the longer of the two stays.
 */
function moveLongCityStays(stops: Stop[], list: Option[], interests: Interest[]): Stop[] {
  const moved = [...stops];
  stops.forEach(({ place: city }, i) => {
    const { nights } = moved[i];
    if (nights < LONG_STAY_NIGHTS) return;
    const beach = moved.findIndex((s) => suitsInstead(s.place, city, interests));
    if (beach < 0) {
      moved[i] = { place: resortFor(city, list, interests) ?? city, nights };
    } else if (nights > moved[beach].nights) {
      moved[i] = { place: city, nights: moved[beach].nights };
      moved[beach] = { ...moved[beach], nights };
    }
  });
  return moved;
}

/** A route's stops without two for the same stay, and with long stays in a city moved to the coast near it. */
export function tidyStops(stops: Stop[], list: Option[], interests: Interest[]): Stop[] {
  const countOf = new Map(list.map((o) => [o.place.id, o.hotelCount]));
  return joinNear(moveLongCityStays(joinNear(stops, countOf, interests), list, interests), countOf, interests);
}
