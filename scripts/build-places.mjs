// Builds src/data/places.json and src/data/areas.json from Agoda's hotel data CSV.
//
//   npm run build:places -- /path/to/agoda-hotels.csv

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES, csvPathFromArgs, distanceKm, isMisfiled, readHotelRows } from "./agoda-csv.mjs";

const MIN_LISTINGS = 10;
/** Cities kept with fewer listings: Cunca Wulang, once the hotels that aren't there are left out. */
const KEPT_SMALL = new Set([737559]);
/** An area with fewer matched hotels is left out. */
export const MIN_AREA_MATCHES = 10;
/** An area whose hotels centre on a point further than this from its town is left out. */
export const MAX_KM_FROM_CENTRE = 15;
const MAX_AREA_SPREAD_KM = 15;

const REQUIRED_COLUMNS = [
  "hotel_name",
  "addressline1",
  "city",
  "country",
  "countryisocode",
  "latitude",
  "longitude",
  "city_id",
];

/**
 * Popular areas that Agoda files under a bigger city: hotels whose address or name
 * contains one of `terms` (whole words) after removing the `exclude` phrases.
 *
 * Optional extras:
 * - `alsoCities`: Agoda cities whose hotels all belong to the area, as Agoda's own
 *   small "Lapu-Lapu City" does to Mactan. The area's record lists their ids, so
 *   the app shows their hotels too.
 * - `nearby`: other words that count for the area only within `withinKm` of the
 *   median of the hotels its own terms match. Port Barton is in the municipality of
 *   San Vicente, so "San Vicente" near Port Barton means Port Barton.
 * - `withinKm`: its own terms count only this near `centre`, for a common name.
 * - `everyHotelWithinKm`: every hotel this near `centre` counts, whatever its address says:
 *   for a small island whose hotels are filed under the mainland's town.
 * - `minHotels`: hand-picked, so kept with fewer than 10.
 * - `hotelRadiusKm`: its page lists the hotels this far from its pin, not at most 10 km.
 *
 * `centre` is the town's centre (approximate, from public maps), used only to check
 * the result (and for `withinKm`): an area whose hotels centre on a point more than
 * 15 km away is left out. It is never stored: an area's position is always the median of its hotels.
 */
export const AREAS = [
  // Bali
  { name: "Ubud", countryCode: "ID", terms: ["ubud"], parent: "Bali", centre: [-8.5069, 115.2625] },
  { name: "Canggu", countryCode: "ID", terms: ["canggu"], parent: "Bali", centre: [-8.6478, 115.1385] },
  { name: "Seminyak", countryCode: "ID", terms: ["seminyak"], parent: "Bali", centre: [-8.6913, 115.1683] },
  { name: "Uluwatu", countryCode: "ID", terms: ["uluwatu"], parent: "Bali", centre: [-8.8291, 115.0849] },
  { name: "Nusa Penida", countryCode: "ID", terms: ["nusa penida"], parent: "Bali", centre: [-8.7278, 115.5444] },
  { name: "Nusa Lembongan", countryCode: "ID", terms: ["lembongan"], parent: "Bali", centre: [-8.6806, 115.4528] },
  {
    name: "Kuta",
    countryCode: "ID",
    terms: ["kuta"],
    // South Kuta ("Kuta Sel.") is the Jimbaran–Nusa Dua–Uluwatu district, North Kuta
    // is Canggu's, and "New Kuta" is a resort at Uluwatu.
    exclude: ["kuta sel", "kuta selatan", "south kuta", "kuta utara", "north kuta", "new kuta"],
    parent: "Bali",
    centre: [-8.718, 115.169],
  },
  { name: "Sanur", countryCode: "ID", terms: ["sanur"], parent: "Bali", centre: [-8.688, 115.262] },
  { name: "Nusa Dua", countryCode: "ID", terms: ["nusa dua"], parent: "Bali", centre: [-8.8008, 115.2317] },
  { name: "Jimbaran", countryCode: "ID", terms: ["jimbaran"], parent: "Bali", centre: [-8.7908, 115.1606] },
  { name: "Amed", countryCode: "ID", terms: ["amed"], parent: "Bali", centre: [-8.335, 115.648] },
  { name: "Lovina", countryCode: "ID", terms: ["lovina"], parent: "Bali", centre: [-8.159, 115.027] },
  { name: "Sidemen", countryCode: "ID", terms: ["sidemen"], parent: "Bali", centre: [-8.484, 115.443] },
  // "Munduk" is part of many villages' names, from Canggu to Karangasem.
  { name: "Munduk", countryCode: "ID", terms: ["munduk"], withinKm: 7, parent: "Bali", centre: [-8.2655, 115.0605] },
  // Lombok, and the three Gili islands one by one
  { name: "Kuta (Lombok)", countryCode: "ID", terms: ["kuta"], parent: "Lombok", centre: [-8.895, 116.283] },
  { name: "Senggigi", countryCode: "ID", terms: ["senggigi"], parent: "Lombok", centre: [-8.491, 116.042] },
  { name: "Selong Belanak", countryCode: "ID", terms: ["selong belanak"], parent: "Lombok", centre: [-8.8718, 116.1681] },
  { name: "Gerupuk", countryCode: "ID", terms: ["gerupuk"], parent: "Lombok", centre: [-8.9109, 116.3443] },
  { name: "Ekas", countryCode: "ID", terms: ["ekas"], parent: "Lombok", centre: [-8.8737, 116.4558] },
  { name: "Sembalun", countryCode: "ID", terms: ["sembalun"], parent: "Lombok", centre: [-8.3655, 116.5349] },
  { name: "Senaru", countryCode: "ID", terms: ["senaru"], parent: "Lombok", centre: [-8.3029, 116.4007] },
  { name: "Gili Trawangan", countryCode: "ID", terms: ["gili trawangan", "trawangan"], parent: "Lombok", centre: [-8.351, 116.038] },
  { name: "Gili Meno", countryCode: "ID", terms: ["gili meno"], parent: "Lombok", centre: [-8.35, 116.057] },
  { name: "Gili Air", countryCode: "ID", terms: ["gili air"], parent: "Lombok", centre: [-8.358, 116.082] },
  // Palawan
  { name: "El Nido", countryCode: "PH", terms: ["el nido"], parent: "Palawan", centre: [11.1956, 119.4074] },
  { name: "Coron", countryCode: "PH", terms: ["coron"], parent: "Palawan", centre: [11.9986, 120.2043] },
  {
    name: "Port Barton",
    countryCode: "PH",
    terms: ["port barton"],
    nearby: { terms: ["san vicente"], withinKm: 5 },
    parent: "Palawan",
    centre: [10.406, 119.169],
  },
  { name: "Puerto Princesa", countryCode: "PH", terms: ["puerto princesa"], parent: "Palawan", centre: [9.7392, 118.7353] },
  {
    // San Vicente town and its Long Beach; near Port Barton, "San Vicente" means Port Barton.
    name: "Long Beach (San Vicente)",
    countryCode: "PH",
    terms: ["long beach", "san vicente", "alimanguan", "new agutaya"],
    parent: "Palawan",
    centre: [10.56, 119.3],
  },
  { name: "Nacpan Beach", countryCode: "PH", terms: ["nacpan"], parent: "Palawan", centre: [11.316, 119.418] },
  // Cebu
  {
    name: "Cebu City",
    countryCode: "PH",
    terms: ["cebu city"],
    // Many Cebu City addresses end in plain "Cebu", like every other town's.
    nearby: { terms: ["cebu"], withinKm: 3 },
    parent: "Cebu",
    centre: [10.293, 123.902],
  },
  {
    name: "Mactan (Lapu-Lapu)",
    countryCode: "PH",
    terms: ["mactan", "lapu-lapu", "lapu lapu", "lapulapu"],
    // Camp Lapu-Lapu and Lapu-Lapu Street are in Cebu City.
    exclude: ["camp lapu-lapu", "camp lapu lapu", "lapu-lapu st", "lapu-lapu street", "lapu lapu st", "lapu lapu street"],
    alsoCities: ["Lapu-Lapu City"],
    parent: "Cebu",
    centre: [10.3, 123.97],
  },
  { name: "Moalboal", countryCode: "PH", terms: ["moalboal"], parent: "Cebu", centre: [9.948, 123.398] },
  { name: "Oslob", countryCode: "PH", terms: ["oslob"], parent: "Cebu", centre: [9.517, 123.433] },
  { name: "Malapascua", countryCode: "PH", terms: ["malapascua"], parent: "Cebu", centre: [11.33, 124.113] },
  {
    name: "Bantayan Island",
    countryCode: "PH",
    terms: ["bantayan"],
    // Bantayan Road is a street in Moalboal and another in Cebu City.
    exclude: ["bantayan road", "bantayan rd", "bantayan 1", "bantayan 2", "bantayan uno"],
    parent: "Cebu",
    centre: [11.168, 123.722],
  },
  {
    name: "Camotes Islands",
    countryCode: "PH",
    terms: ["camotes"],
    // Its towns' names count only on the islands: "San Francisco St." is common.
    nearby: { terms: ["san francisco", "santiago", "poro", "pilar", "tudela"], withinKm: 12 },
    parent: "Cebu",
    centre: [10.65, 124.35],
  },
  // Siargao: the island's own pin is at General Luna, in the south
  { name: "Pacifico", countryCode: "PH", terms: ["pacifico"], parent: "Siargao Island", centre: [9.9467, 126.1013] },
  // Bohol
  { name: "Panglao", countryCode: "PH", terms: ["panglao"], parent: "Bohol", centre: [9.58, 123.75] },
  { name: "Tagbilaran", countryCode: "PH", terms: ["tagbilaran"], parent: "Bohol", centre: [9.65, 123.853] },
  // Anda's beaches run on into Guindulman's.
  { name: "Anda", countryCode: "PH", terms: ["anda", "guindulman"], parent: "Bohol", centre: [9.744, 124.577] },
  { name: "Loboc", countryCode: "PH", terms: ["loboc"], parent: "Bohol", centre: [9.637, 124.031] },
  // Ilocos
  { name: "Vigan", countryCode: "PH", terms: ["vigan"], parent: "Ilocos Sur", centre: [17.5747, 120.3869] },
  { name: "Laoag", countryCode: "PH", terms: ["laoag"], parent: "Ilocos Norte", centre: [18.1978, 120.5936] },
  { name: "Pagudpud", countryCode: "PH", terms: ["pagudpud"], parent: "Ilocos Norte", centre: [18.56, 120.79] },
  // Thailand
  { name: "Railay", countryCode: "TH", terms: ["railay", "railei"], parent: "Krabi", centre: [8.0117, 98.8378] },
  { name: "Koh Yao Noi", countryCode: "TH", terms: ["koh yao noi", "ko yao noi"], parent: null, centre: [8.1386, 98.6136] },
  // The two Trang islands, picked by hand (30 Dec 2026). Koh Ngai's hotels are filed under Krabi.
  { name: "Koh Ngai", countryCode: "TH", terms: ["koh ngai"], everyHotelWithinKm: 3, minHotels: 3, parent: "Krabi", centre: [7.4136, 99.2076] },
  { name: "Koh Libong", countryCode: "TH", terms: ["libong"], withinKm: 5.5, everyHotelWithinKm: 5.5, minHotels: 3, parent: "Trang", centre: [7.2285, 99.3817] },
  // Sumatra: the surf beaches from Krui town to Tanjung Setia, 14 km apart, filed under Bandar Lampung.
  {
    name: "Krui (Tanjung Setia)",
    countryCode: "ID",
    terms: ["krui", "tanjung setia", "walur", "pesisir"],
    withinKm: 16,
    minHotels: 3,
    hotelRadiusKm: 15,
    parent: "Bandar Lampung",
    centre: [-5.25, 103.95],
  },
  // Malaysia: the two Perhentian islands one by one
  { name: "Perhentian Besar", countryCode: "MY", terms: ["perhentian besar"], parent: "Perhentian Islands", centre: [5.9, 102.755] },
  { name: "Perhentian Kecil", countryCode: "MY", terms: ["perhentian kecil"], parent: "Perhentian Islands", centre: [5.916, 102.723] },
];

/**
 * Places whose hotels are so spread out that their median is in empty country: the pin is
 * the median of the hotels within `PIN_KM` of the village where most of them are. `near`
 * is that village, from the hotels themselves (Dec 2026). By Agoda city id, or an area's name.
 */
export const PIN_KM = 2;
export const VILLAGE_PINS = new Map([
  [19476, [16.9127, 121.0602]], // Banaue: the town, not halfway to Batad
  [716194, [-7.9217, 112.9657]], // Bromo: Cemoro Lawang, the village on the rim
  [737559, [-8.558, 120.0035]], // Cunca Wulang: the village by the falls on Flores
  [512968, [2.6751, 98.8545]], // Samosir: Tuktuk
  ["Ekas", [-8.8751, 116.4547]], // the village, not halfway to the surf resorts 3 km south
]);

/** "Kuta (Lombok)" → "area-kuta-lombok". */
export const areaId = (name) =>
  `area-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

const round4 = (value) => Math.round(value * 10_000) / 10_000;

export function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

const percentile = (values, fraction) =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

/**
 * Matches any of the terms as whole words, in any letter case, so "coron" matches
 * "Coron, Palawan" but not "Corong Corong". Terms must not contain regex syntax.
 */
export const wholeWords = (terms) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.join("|")})(?![\\p{L}\\p{N}])`, "iu");

/** The value that occurs most often. */
function mostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

const located = (hotels) => hotels.filter((h) => h.lat && h.lng);

const medianPosition = (hotels) => ({
  lat: round4(median(hotels.map((h) => h.lat))),
  lng: round4(median(hotels.map((h) => h.lng))),
});

/** Returns the Southeast Asian hotels, trimmed to what we use. */
async function readHotels(csvPath) {
  const hotels = [];
  for await (const row of readHotelRows(csvPath, REQUIRED_COLUMNS)) {
    if (isMisfiled(Number(row.city_id), { lat: Number(row.latitude), lng: Number(row.longitude) })) continue;
    hotels.push({
      cityId: Number(row.city_id),
      city: row.city.replace(/\s+/g, " ").trim(),
      countryCode: row.countryisocode,
      country: row.country,
      // Blank coordinates become 0, which is ignored along with real zeros.
      lat: Number(row.latitude) || 0,
      lng: Number(row.longitude) || 0,
      searchText: `${row.addressline1}\n${row.hotel_name}`,
    });
  }
  return hotels;
}

export function pinOf(cityOrArea, hotels) {
  const [lat, lng] = VILLAGE_PINS.get(cityOrArea) ?? [];
  const village = lat === undefined ? [] : hotels.filter((h) => distanceKm({ lat, lng }, h) <= PIN_KM);
  return medianPosition(village.length ? village : hotels);
}

function buildCityPlaces(hotels) {
  const summary = Object.fromEntries(
    [...COUNTRIES].map((code) => [code, { kept: 0, dropped: 0 }]),
  );
  const hotelsByCity = new Map();
  for (const hotel of hotels) {
    const group = hotelsByCity.get(hotel.cityId);
    if (group) group.push(hotel);
    else hotelsByCity.set(hotel.cityId, [hotel]);
  }

  const places = [];
  for (const [cityId, group] of hotelsByCity) {
    const countryCode = mostCommon(group.map((h) => h.countryCode));
    const name = mostCommon(group.map((h) => h.city));
    const positioned = located(group);
    if ((group.length < MIN_LISTINGS && !KEPT_SMALL.has(cityId)) || !positioned.length || !name) {
      summary[countryCode].dropped++;
      continue;
    }
    summary[countryCode].kept++;
    places.push({
      id: `agoda-${cityId}`,
      agodaCityId: cityId,
      name,
      countryCode,
      country: group.find((h) => h.countryCode === countryCode).country,
      ...pinOf(cityId, positioned),
      hotelCount: group.length,
    });
  }
  places.sort(
    (a, b) => b.hotelCount - a.hotelCount || a.agodaCityId - b.agodaCityId,
  );
  return { places, summary };
}

/**
 * Which areas a hotel's address or name names. Exclude phrases are removed first, so
 * "Jimbaran, Kuta Sel." does not count as Kuta.
 */
function areasNamedBy(hotel, areas) {
  return areas.filter(({ terms, exclude, alsoCities, withinKm, everyHotelWithinKm, centre }) => {
    if (alsoCities?.includes(hotel.city)) return true;
    if (everyHotelWithinKm && distanceKm({ lat: centre[0], lng: centre[1] }, hotel) <= everyHotelWithinKm) return true;
    if (withinKm && distanceKm({ lat: centre[0], lng: centre[1] }, hotel) > withinKm) return false;
    const text = exclude
      ? hotel.searchText.replace(new RegExp(wholeWords(exclude).source, "giu"), " ")
      : hotel.searchText;
    return wholeWords(terms).test(text);
  });
}

/** The median position of the hotels that name only that area, by area name. */
function coresOf(entries, areas) {
  return new Map(
    areas.map((area) => {
      const only = entries.filter(({ named }) => named.length === 1 && named[0] === area);
      return [area.name, only.length ? medianPosition(only.map(({ hotel }) => hotel)) : null];
    }),
  );
}

/**
 * Gives each hotel to one area at most. A hotel that names several (say "Jl. Raya
 * Uluwatu, Jimbaran") goes to the nearest of them, measured from the median of the
 * hotels that name only that area.
 */
export function assignHotels(hotels, areas) {
  const entries = hotels.map((hotel) => ({ hotel, named: areasNamedBy(hotel, areas) }));
  const ownCores = coresOf(entries, areas);
  for (const area of areas.filter((a) => a.nearby)) {
    const core = ownCores.get(area.name);
    if (!core) continue;
    const words = wholeWords(area.nearby.terms);
    for (const entry of entries) {
      if (
        !entry.named.includes(area) &&
        words.test(entry.hotel.searchText) &&
        distanceKm(core, entry.hotel) <= area.nearby.withinKm
      ) {
        entry.named.push(area);
      }
    }
  }
  const assigned = new Map(areas.map((area) => [area.name, []]));
  const several = [];
  for (const { hotel, named } of entries) {
    if (named.length === 1) assigned.get(named[0].name).push(hotel);
    else if (named.length > 1) several.push({ hotel, named });
  }
  const cores = coresOf(entries, areas);
  for (const { hotel, named } of several) {
    const nearest =
      named
        .filter((area) => cores.get(area.name))
        .sort((a, b) => distanceKm(cores.get(a.name), hotel) - distanceKm(cores.get(b.name), hotel))[0] ??
      named[0];
    assigned.get(nearest.name).push(hotel);
  }
  return { assigned, shared: several.length };
}

/**
 * `minMatches` is lowered only by tests, whose made-up file is small.
 */
function buildAreas(hotels, today, { areas: config = AREAS, minMatches = MIN_AREA_MATCHES } = {}) {
  const areas = [];
  const report = [];
  const positioned = located(hotels);

  // Areas compete for hotels only with others in the same country and city.
  const groups = Map.groupBy(config, (a) => `${a.countryCode}|${a.parent}`);
  const assignedByName = new Map();
  for (const group of groups.values()) {
    const { countryCode, parent } = group[0];
    const cities = new Set([parent, ...group.flatMap((a) => a.alsoCities ?? [])]);
    const pool = positioned.filter(
      (h) => h.countryCode === countryCode && (parent === null || cities.has(h.city)),
    );
    const { assigned } = assignHotels(pool, group);
    for (const [name, matches] of assigned) assignedByName.set(name, matches);
  }

  for (const { name, countryCode, centre, alsoCities, minHotels = MIN_AREA_MATCHES, hotelRadiusKm } of config) {
    const matches = assignedByName.get(name);
    const least = Math.min(minMatches, minHotels);
    if (matches.length < least) {
      report.push({
        name,
        matches: matches.length,
        spreadKm: null,
        kmFromCentre: null,
        warning: `left out: fewer than ${least} matched hotels`,
      });
      continue;
    }
    const position = pinOf(name, matches);
    const kmFromCentre =
      Math.round(distanceKm(position, { lat: centre[0], lng: centre[1] }) * 10) / 10;
    const exactSpreadKm = percentile(
      matches.map((h) => distanceKm(position, h)),
      0.9,
    );
    const spreadKm = Math.round(exactSpreadKm * 10) / 10;
    if (kmFromCentre > MAX_KM_FROM_CENTRE) {
      report.push({
        name,
        matches: matches.length,
        spreadKm,
        kmFromCentre,
        warning: `left out: hotels centre ${kmFromCentre} km from the town`,
      });
      continue;
    }
    report.push({
      name,
      matches: matches.length,
      spreadKm,
      kmFromCentre,
      warning: spreadKm > MAX_AREA_SPREAD_KM ? `spread over ${MAX_AREA_SPREAD_KM} km` : "",
    });
    const parentAgodaCityId = mostCommon(matches.map((h) => h.cityId));
    const extraAgodaCityIds = [
      ...new Set(
        matches.filter((h) => alsoCities?.includes(h.city)).map((h) => h.cityId),
      ),
    ].filter((id) => id !== parentAgodaCityId);
    areas.push({
      id: areaId(name),
      name,
      countryCode,
      country: matches[0].country,
      parentAgodaCityId,
      ...(extraAgodaCityIds.length && { extraAgodaCityIds }),
      ...position,
      hotelCount: matches.length,
      spreadKm,
      ...(hotelRadiusKm && { hotelRadiusKm }),
      provenance: {
        source: "derived from Agoda hotel addresses",
        lastChecked: today,
        confidence: "indicative",
      },
    });
  }
  return { areas, report };
}

/** `today` is an ISO date (YYYY-MM-DD). */
export async function buildPlaces(csvPath, today, areaOptions) {
  const hotels = await readHotels(csvPath);
  return { ...buildCityPlaces(hotels), ...buildAreas(hotels, today, areaOptions) };
}

/** One entry per line keeps the file small and its diffs readable. */
const toJson = (entries) =>
  `[\n${entries.map((entry) => `  ${JSON.stringify(entry)}`).join(",\n")}\n]\n`;

async function main() {
  const csvPath = csvPathFromArgs("build:places");
  const today = new Date().toISOString().slice(0, 10);
  const { places, summary, areas, report } = await buildPlaces(csvPath, today);

  const outDir = fileURLToPath(new URL("../src/data/", import.meta.url));
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "places.json"), toJson(places));
  // Those picked by hand are build:picked-areas' (hotelIds or noHotels): kept as they are.
  const current = JSON.parse(await readFile(path.join(outDir, "areas.json"), "utf8"));
  const picked = current.filter((a) => a.hotelIds || a.noHotels);
  await writeFile(path.join(outDir, "areas.json"), toJson([...areas, ...picked]));

  console.log(`Places with at least ${MIN_LISTINGS} listings:`);
  console.table(summary);
  console.log(`${places.length} places and ${areas.length} areas written to ${outDir}`);
  console.table(report);
  for (const { name, warning } of report) {
    if (warning) console.warn(`${warning.startsWith("left out") ? "SKIPPED" : "WARNING"} ${name}: ${warning}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
