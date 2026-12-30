// SERVER ONLY. Every place, with whether travellers go there, and the lists kept by hand
// that say which come first.

import rawTraveller from "../data/traveller-places.json";
import { placeEntries } from "./place-index";
import { currentPlaceId } from "./regions";
import type { Place } from "./types";

export type CoveragePlace = { place: Place; hotels: number; traveller: boolean };

const travellerIds = new Set([
  ...placeEntries.filter(({ place }) => place.kind !== "agoda").map(({ place }) => place.id),
  ...Object.values(rawTraveller).filter(Array.isArray).flat().map(currentPlaceId),
]);
/** Kept only so that older trip links open (the Gili Islands). */
const RETIRED = new Set(["area-gili-islands"]);

/** Every place; `traveller`: full guides, areas and src/data/traveller-places.json. */
export const coveragePlaces: CoveragePlace[] = placeEntries.map(({ place, hotelCount }) => ({
  place,
  hotels: hotelCount,
  traveller: travellerIds.has(place.id) && !RETIRED.has(place.id),
}));

/** The biggest transport hubs: private transfers are sold there. */
export const MAJOR_HUBS = [
  "agoda-9395", // Bangkok
  "phuket",
  "agoda-7401", // Chiang Mai
  "agoda-2758", // Hanoi
  "agoda-13170", // Ho Chi Minh City
  "agoda-16440", // Da Nang
  "agoda-1622", // Manila
  "area-cebu-city",
  "area-puerto-princesa",
  "agoda-17193", // Bali
  "agoda-8691", // Jakarta
  "agoda-14524", // Kuala Lumpur
  "agoda-16087", // Penang
  "agoda-4064", // Singapore
  "agoda-4816", // Phnom Penh
  "agoda-16917", // Siem Reap
  "agoda-10871", // Vientiane
  "agoda-16919", // Luang Prabang
];

/** The latest added to the traveller places by hand, from 28 Dec 2026: before even the others below. */
export const LATEST_PLACES: readonly string[] = [
  "area-selong-belanak",
  "area-gerupuk",
  "area-ekas",
  "area-sembalun",
  "area-senaru",
  "area-pacifico",
  "area-munduk",
  // 30 Dec 2026
  "area-koh-ngai",
  "area-koh-libong",
  "area-krui-tanjung-setia",
];

/** Added to the traveller places by hand: first in line for road distances, the latest first. */
export const NEW_PLACES: readonly string[] = [
  ...LATEST_PLACES,
  // 26 Dec 2026
  "agoda-102326", // Siquijor Island
  "agoda-18874", // Puerto Galera
  "agoda-175256", // La Union
  "agoda-19476", // Banaue
  "agoda-688616", // Sagada
  "agoda-716194", // Bromo
  "agoda-106065", // Banyuwangi
  "agoda-512968", // Samosir
  "agoda-21676", // Koh Kood
  "agoda-17005", // Khao Yai
  "agoda-17243", // Cat Ba Island
  "agoda-228387", // Phong Nha
  "agoda-105652", // Côn Đảo Islands
  "agoda-106021", // Semporna
  "agoda-710566", // Koh Rong Sanloem
];
