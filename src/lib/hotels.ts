// SERVER ONLY: reads data/hotels/ from disk.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { distanceKm } from "./geo";
import { hotelsSchema } from "./schemas";
import type { Hotel, Place } from "./types";

const MAX_HOTELS = 500;
const MIN_AREA_RADIUS_KM = 2;
const MAX_AREA_RADIUS_KM = 10;

/** An area's hotels are those of its parent city within its measured spread. */
export const areaRadiusKm = (spreadKm: number) =>
  Math.min(Math.max(spreadKm, MIN_AREA_RADIUS_KM), MAX_AREA_RADIUS_KM);

/** The most-reviewed hotels for a place, from all those in its Agoda city. */
export function selectHotels(cityHotels: Hotel[], place: Place): Hotel[] {
  const nearby =
    place.kind === "area"
      ? cityHotels.filter(
          (h) => distanceKm(place, h) <= areaRadiusKm(place.spreadKm),
        )
      : cityHotels;
  return nearby
    .toSorted((a, b) => b.reviewCount - a.reviewCount)
    .slice(0, MAX_HOTELS);
}

export async function getHotels(place: Place): Promise<Hotel[]> {
  const cityId =
    place.kind === "area" ? place.parentAgodaCityId : place.agodaCityId;
  const file = path.join(process.cwd(), "data", "hotels", `${cityId}.json`);
  let json: string;
  try {
    json = await readFile(file, "utf8");
  } catch (error) {
    // Some small places have no hotel with enough reviews, and so no file.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return selectHotels(hotelsSchema.parse(JSON.parse(json)), place);
}
