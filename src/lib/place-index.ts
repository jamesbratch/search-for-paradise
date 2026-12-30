// SERVER ONLY: this loads every place. Client components must not import it, or
// the whole list ends up in the browser bundle. Pass them the places they need.

import rawAreas from "../data/areas.json";
import rawPlaces from "../data/places.json";
import rawRetiredAreas from "../data/retired-areas.json";
import { destinations, fullGuidePlaces } from "./destinations";
import { adviceFor } from "./held-back";
import type { SearchEntry } from "./place-search";
import { isPickerOnly, MERGED_NAMES, MOVED_PLACES, type RegionKind, REGIONS, regionOf } from "./regions";
import { agodaPlacesSchema, areasSchema } from "./schemas";
import type { AreaRecord, CountryCode, NoHotels, Place } from "./types";

const agodaPlaces = agodaPlacesSchema.parse(rawPlaces);
const areas = areasSchema.parse(rawAreas);
/** Areas since split up (the Gili Islands). Kept so that older trip links still open. */
const retiredAreas = areasSchema.parse(rawRetiredAreas);

const hotelCountByCity = new Map(
  agodaPlaces.map((p) => [p.agodaCityId, p.hotelCount]),
);
/** The Agoda cities folded into another place, by its id. */
const mergedCityIds = Map.groupBy(
  agodaPlaces.filter((p) => p.id in MOVED_PLACES).map((p) => p.agodaCityId),
  (cityId) => MOVED_PLACES[`agoda-${cityId}`],
);
/** Other names travellers search for: Agoda's own is misspelt, or the draw has another. */
const ALIASES: Readonly<Record<string, string[]>> = {
  "agoda-710778": ["Pangkalan Bun", "Tanjung Puting"],
  "agoda-669494": ["Lembeh"],
  "agoda-669514": ["Phu Chi Fa"],
  "area-koh-ngai": ["Koh Hai"],
  "agoda-694517": ["Masungi"],
  "agoda-702139": ["Biliran"],
  "agoda-700521": ["Manjuyod"],
  "area-kintamani-mt-batur": ["Batur"],
  "area-ijen-licin": ["Kawah Ijen"],
  "area-weh-island-sabang": ["Pulau Weh"],
  "area-thousand-islands": ["Kepulauan Seribu"],
  "area-koh-mook": ["Koh Muk"],
  "area-haad-rin": ["Full Moon"],
  "area-don-det": ["Don Khon", "4000 Islands"],
  "area-anawangin-san-antonio": ["Pundaquit"],
  "area-tabanan-coast-kedungu-tanah-lot": ["Tanah Lot", "Kedungu"],
  "area-olango-island": ["Olango"],
};
const guideCityIds = new Set(destinations.map((d) => d.agodaCityId));

/**
 * Thai islands are always shown as "Koh", matching the curated places. Agoda's own
 * spelling stays in places.json and is what search matches against.
 */
export const displayName = (name: string, countryCode: CountryCode) =>
  countryCode === "TH" ? name.replace(/^Ko /, "Koh ") : name;

/** Every place once: an Agoda city with a full guide appears only as the guide. */
const entries: SearchEntry[] = [
  ...destinations.map(({ agodaCityId }, index) => ({
    place: fullGuidePlaces[index],
    searchName: fullGuidePlaces[index].name,
    hotelCount: hotelCountByCity.get(agodaCityId) ?? 0,
  })),
  ...agodaPlaces
    .filter((p) => !guideCityIds.has(p.agodaCityId) && !(p.id in MOVED_PLACES))
    .map(({ hotelCount, ...place }) => ({
      place: {
        ...place,
        name: MERGED_NAMES[place.id] ?? displayName(place.name, place.countryCode),
        kind: "agoda",
        coverage: "map-hotels",
      } as const,
      searchName: place.name,
      aliases: ALIASES[place.id],
      hotelCount: hotelCount + (mergedCityIds.get(place.id) ?? []).reduce((sum, id) => sum + (hotelCountByCity.get(id) ?? 0), 0),
    })),
  ...[...areas, ...retiredAreas].map(areaEntry),
];
const nameById = new Map(entries.map(({ place }) => [place.id, place.name]));
/** With the UK travel advice against a place on it, wherever it is shown. */
export const placeEntries: SearchEntry[] = entries.map((entry) => {
  const advice = adviceFor(entry.place.id);
  const noHotels = noHotelsAt(entry.place.id);
  return advice || noHotels ? { ...entry, place: { ...entry.place, ...(advice && { advice }), ...(noHotels && { noHotels }) } as Place } : entry;
});

function noHotelsAt(id: string): NoHotels | undefined {
  const record = areas.find((a) => a.id === id)?.noHotels;
  if (!record) return undefined;
  const { baseId, ...rest } = record;
  const name = nameById.get(baseId);
  if (!name) throw new Error(`${id} has an unknown base ${baseId}`);
  return { base: { id: baseId, name }, ...rest };
}

function areaEntry(area: AreaRecord): SearchEntry {
  return {
    place: {
      id: area.id,
      name: area.name,
      countryCode: area.countryCode,
      country: area.country,
      lat: area.lat,
      lng: area.lng,
      kind: "area",
      coverage: "map-hotels",
      parentAgodaCityId: area.parentAgodaCityId,
      spreadKm: area.spreadKm,
      ...(area.hotelRadiusKm && { hotelRadiusKm: area.hotelRadiusKm }),
    },
    searchName: area.name,
    aliases: regionOf(area.id)?.aliases ?? ALIASES[area.id] ?? area.aliases,
    hotelCount: area.hotelCount,
  };
}

const byId = new Map(placeEntries.map(({ place }) => [place.id, place]));

export const getPlace = (id: string): Place | undefined => byId.get(id);
export const isKnownPlace = (id: string) => byId.has(id);

const activeAreas = areas.map((area) => byId.get(area.id)!);

const extraCityIds = new Map(
  areas.map((area) => [area.id, area.extraAgodaCityIds ?? []]),
);

/** Other Agoda cities a place's hotels come from: an area's, or a duplicate's merged into it. */
export const extraAgodaCityIdsOf = (placeId: string): number[] => [
  ...new Set([...(extraCityIds.get(placeId) ?? []), ...(mergedCityIds.get(placeId) ?? [])]),
];

const hotelIds = new Map(areas.flatMap((a) => (a.hotelIds || a.noHotels ? [[a.id, new Set(a.hotelIds)] as const] : [])));
/** The very hotels an area picked by hand lists; undefined for any other place. */
export const hotelIdsOf = (placeId: string): ReadonlySet<number> | undefined => hotelIds.get(placeId);
/** Hotels of an area picked by hand: no other area lists them. */
export const pickedHotelIds: ReadonlySet<number> = new Set([...hotelIds.values()].flatMap((ids) => [...ids]));

/** The current areas of an Agoda city (not retired ones), e.g. Bali's beach towns. */
export const areasIn = (agodaCityId: number): Place[] =>
  activeAreas.filter((p) => p.kind === "area" && p.parentAgodaCityId === agodaCityId);

/** A region's question and choices, as search and the trip screen show them. */
export type RegionPicker = {
  /** The region itself, e.g. Palawan. */
  place: Place;
  kind: RegionKind;
  /** Bali and Lombok only: the region itself may be added. */
  addable: boolean;
  options: Place[];
};

const pickers = new Map(
  REGIONS.map((region) => {
    const place = byId.get(region.id);
    const options = region.optionIds.map((id) => byId.get(id));
    if (!place || options.some((o) => !o)) {
      throw new Error(`Region ${region.id} names an unknown place`);
    }
    const picker: RegionPicker = {
      place,
      kind: region.kind,
      addable: region.addable,
      options: options as Place[],
    };
    return [region.id, picker];
  }),
);

/** The picker for a region, or undefined for an ordinary place. */
export const regionPicker = (id: string): RegionPicker | undefined => pickers.get(id);

/** Those of a trip's places that are regions since split up ("Palawan", in older links), with their towns. */
export const splitsFor = (ids: string[]): Record<string, RegionPicker> =>
  Object.fromEntries(ids.filter(isPickerOnly).map((id) => [id, pickers.get(id)!]));

const cityByAgodaId = new Map(
  placeEntries
    .map(({ place }) => place)
    .filter((p) => p.kind !== "area")
    .map((p) => [p.agodaCityId, p]),
);

/** The city an area belongs to, as a place (a full guide when there is one). */
export const parentCity = (place: Place): Place | undefined =>
  place.kind === "area" ? cityByAgodaId.get(place.parentAgodaCityId) : undefined;
