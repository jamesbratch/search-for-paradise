// SERVER ONLY: reads data/hotels/ from disk.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { agodaCityIdOf } from "./agoda-link";
import { distanceKm } from "./geo";
import { areasIn, extraAgodaCityIdsOf, hotelIdsOf, pickedHotelIds } from "./place-index";
import { hotelsSchema } from "./schemas";
import type { Hotel, Place } from "./types";

const MAX_HOTELS = 500;
const MIN_AREA_RADIUS_KM = 2;
const MAX_AREA_RADIUS_KM = 10;

/** An area's hotels are those of its parent city within its measured spread. */
export const areaRadiusKm = (spreadKm: number) =>
  Math.min(Math.max(spreadKm, MIN_AREA_RADIUS_KM), MAX_AREA_RADIUS_KM);

/**
 * The most-reviewed hotels for a place, from all those in its Agoda city. An area
 * has the hotels within its radius, except those nearer the centre of another area
 * of the same city that also reaches them (`neighbours`): each hotel is shown in
 * one area only, so Kuta and Seminyak never list the same hotel.
 */
export function selectHotels(cityHotels: Hotel[], place: Place, neighbours: Place[] = []): Hotel[] {
  const reaches = (area: Place, hotel: Hotel) =>
    area.kind === "area" && distanceKm(area, hotel) <= (area.hotelRadiusKm ?? areaRadiusKm(area.spreadKm));
  const others = neighbours.filter((n) => n.id !== place.id);
  const nearby =
    place.kind === "area"
      ? cityHotels.filter((h) => {
          if (!reaches(place, h)) return false;
          const here = distanceKm(place, h);
          return !others.some((o) => reaches(o, h) && distanceKm(o, h) < here);
        })
      : cityHotels;
  return mostReviewed(nearby);
}

const mostReviewed = (hotels: Hotel[]) => hotels.toSorted((a, b) => b.reviewCount - a.reviewCount).slice(0, MAX_HOTELS);

async function readCityHotels(agodaCityId: number): Promise<Hotel[]> {
  const file = path.join(process.cwd(), "data", "hotels", `${agodaCityId}.json`);
  let json: string;
  try {
    json = await readFile(file, "utf8");
  } catch (error) {
    // Some small places have no hotel with enough reviews, and so no file.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return hotelsSchema.parse(JSON.parse(json));
}

export async function getHotels(place: Place): Promise<Hotel[]> {
  // Mactan also has the hotels Agoda files under its own small "Lapu-Lapu City", and a
  // town Agoda lists twice has both lists'.
  const cityIds = [agodaCityIdOf(place), ...extraAgodaCityIdsOf(place.id)];
  const cityHotels = (await Promise.all(cityIds.map(readCityHotels))).flat();
  const ownIds = hotelIdsOf(place.id);
  if (ownIds) return mostReviewed(cityHotels.filter((h) => ownIds.has(h.agodaHotelId)));
  // A retired area (the Gili Islands, from older links) keeps all of its hotels.
  const neighbours = place.kind === "area" ? areasIn(place.parentAgodaCityId) : [];
  return selectHotels(
    place.kind === "area" ? cityHotels.filter((h) => !pickedHotelIds.has(h.agodaHotelId)) : cityHotels,
    place,
    neighbours.some((n) => n.id === place.id) ? neighbours : [],
  );
}
