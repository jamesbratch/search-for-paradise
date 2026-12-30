// Adds the places picked by hand (scripts/picked-areas.json) to src/data/areas.json:
//
//   npm run build:picked-areas -- /path/to/agoda-hotels.csv
//
// Every other area is left as it is, and build:places keeps these. Each lists exactly the
// hotels found for it (`hotelIds`), from those in data/hotels, however far apart they are.
// In the config:
// - `terms`, `centre`, `withinKm`: a hotel whose address or name has one of the terms,
//   this near the centre, is the place's. One that matches several places is the nearest's.
//   So is any other hotel within 2 km of its position, unless another area's is nearer.
// - `pin`: its position, from GeoNames, where the hotels' middle is out in the country or
//   the sea. Without it, the median of its hotels.
// - `hotelIds`: a small island's hotels, picked one by one instead of by terms.
// - `noHotels`: a stop with none we can list, the nearest base that has some, and whether
//   people camp or stay in homestays there.

import { readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { COUNTRIES, csvPathFromArgs, distanceKm, isMisfiled, readHotelRows } from "./agoda-csv.mjs";
import { median, wholeWords } from "./build-places.mjs";

const COLUMNS = ["hotel_id", "hotel_name", "addressline1", "countryisocode", "latitude", "longitude", "city_id"];
/** A hotel this near is the place's even if its address doesn't say so. */
const BESIDE_KM = 2;
const COUNTRY_NAMES = { PH: "Philippines", ID: "Indonesia", TH: "Thailand", MY: "Malaysia", LA: "Laos" };

/** Small letters without accents, and a space for anything else: "Don Khône, " is "don khone". */
const plain = (text) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ");

const round4 = (value) => Math.round(value * 10_000) / 10_000;

function mostCommonFirst(values) {
  return [...Map.groupBy(values, (v) => v)].sort((a, b) => b[1].length - a[1].length).map(([value]) => value);
}

/**
 * `hotels`: { id, cityId, countryCode, lat, lng, text }. `listedIn`: hotel id → the Agoda city
 * whose file in data/hotels lists it. `others`: the areas there are already. `cityOf`: the Agoda city of each other place, for a
 * stop without hotels, which is filed under its base's.
 */
export function buildPickedAreas(config, hotels, listedIn, today, others = [], cityOf = new Map()) {
  const byTerms = config.filter((c) => c.terms);
  const matcher = new Map(byTerms.map((c) => [c, wholeWords(c.terms.map(plain))]));
  const at = (c) => ({ lat: (c.pin ?? c.centre)[0], lng: (c.pin ?? c.centre)[1] });
  const pickedIds = new Map(config.flatMap((c) => (c.hotelIds ?? []).map((id) => [id, c])));
  const matches = new Map(config.map((c) => [c, []]));
  for (const hotel of hotels) {
    const picked = pickedIds.get(hotel.id);
    const [nearest] = picked
      ? [picked]
      : byTerms
          .filter((c) => c.countryCode === hotel.countryCode && distanceKm({ lat: c.centre[0], lng: c.centre[1] }, hotel) <= c.withinKm && matcher.get(c).test(hotel.text))
          .sort((a, b) => distanceKm(at(a), hotel) - distanceKm(at(b), hotel));
    if (nearest) matches.get(nearest).push(hotel);
  }
  const middle = (list) => ({ lat: round4(median(list.map((h) => h.lat))), lng: round4(median(list.map((h) => h.lng))) });
  const pins = new Map(
    config.filter((c) => c.pin || matches.get(c).length).map((c) => [c, c.pin ? { lat: c.pin[0], lng: c.pin[1] } : middle(matches.get(c))]),
  );
  const taken = new Set([...matches.values()].flat().map((h) => h.id));
  const beside = new Map(config.map((c) => [c, []]));
  for (const hotel of hotels) {
    if (taken.has(hotel.id) || !listedIn.has(hotel.id)) continue;
    const [nearest] = [...pins, ...others.map((o) => [o, o])]
      .map(([place, pin]) => ({ place, km: distanceKm(pin, hotel) }))
      .filter(({ km }) => km <= BESIDE_KM)
      .sort((a, b) => a.km - b.km);
    if (nearest?.place.terms) beside.get(nearest.place).push(hotel);
  }
  const listedFor = (c) => (c.noHotels ? [] : [...matches.get(c), ...beside.get(c)].filter((h) => listedIn.has(h.id)));
  const empty = config.filter((c) => !c.noHotels && !listedFor(c).length).map((c) => c.name);
  if (empty.length) throw new Error(`No hotels to list, so each needs noHotels: ${empty.join(", ")}`);
  const built = config.map((c) => {
    const found = matches.get(c);
    const listed = listedFor(c);
    const position = pins.get(c);
    const distances = listed.map((h) => distanceKm(position, h)).sort((a, b) => a - b);
    const [parentAgodaCityId, ...extraAgodaCityIds] = mostCommonFirst(listed.map((h) => listedIn.get(h.id)));
    return {
      id: c.id,
      name: c.name,
      countryCode: c.countryCode,
      country: COUNTRY_NAMES[c.countryCode],
      ...(parentAgodaCityId && { parentAgodaCityId }),
      ...(extraAgodaCityIds.length && { extraAgodaCityIds }),
      ...position,
      hotelCount: c.noHotels ? 0 : Math.max(found.length, listed.length),
      spreadKm: distances.length ? Math.round(distances[Math.ceil(distances.length * 0.9) - 1] * 10) / 10 : 0,
      ...(c.aliases && { aliases: c.aliases }),
      ...(c.noHotels ? { noHotels: c.noHotels } : { hotelIds: listed.map((h) => h.id).sort((a, b) => a - b) }),
      provenance: {
        source: c.pin ? "GeoNames (CC BY 4.0), picked by hand" : "derived from Agoda hotel addresses",
        lastChecked: today,
        confidence: "indicative",
      },
    };
  });
  const cities = new Map([...cityOf, ...built.map((a) => [a.id, a.parentAgodaCityId])]);
  return built.map((a) => {
    if (a.parentAgodaCityId) return a;
    const parentAgodaCityId = cities.get(a.noHotels.baseId);
    if (!parentAgodaCityId) throw new Error(`${a.name}: no such base ${a.noHotels.baseId}`);
    return { ...a, parentAgodaCityId };
  });
}

/** Whether an area in areas.json is one of these. */
export const isPicked = (area) => Boolean(area.hotelIds || area.noHotels);

async function main() {
  const csvPath = csvPathFromArgs("build:picked-areas");
  const url = (relative) => new URL(relative, import.meta.url);
  const config = JSON.parse(await readFile(url("picked-areas.json"), "utf8"));

  const listedIn = new Map();
  for (const file of await readdir(url("../data/hotels/"))) {
    if (!/^\d+\.json$/.test(file)) continue;
    for (const { agodaHotelId } of JSON.parse(await readFile(url(`../data/hotels/${file}`), "utf8"))) listedIn.set(agodaHotelId, parseInt(file));
  }
  const hotels = [];
  for await (const row of readHotelRows(csvPath, COLUMNS)) {
    const [lat, lng, cityId] = [Number(row.latitude), Number(row.longitude), Number(row.city_id)];
    if (!COUNTRIES.has(row.countryisocode) || !lat || !lng || isMisfiled(cityId, { lat, lng })) continue;
    hotels.push({ id: Number(row.hotel_id), countryCode: row.countryisocode, lat, lng, text: plain(`${row.addressline1} ${row.hotel_name}`) });
  }

  const areasPath = fileURLToPath(url("../src/data/areas.json"));
  const others = JSON.parse(await readFile(areasPath, "utf8")).filter((a) => !isPicked(a));
  const places = JSON.parse(await readFile(url("../src/data/places.json"), "utf8"));
  const cityOf = new Map([...places.map((p) => [p.id, p.agodaCityId]), ...others.map((a) => [a.id, a.parentAgodaCityId])]);
  const picked = buildPickedAreas(config, hotels, listedIn, new Date().toISOString().slice(0, 10), others, cityOf);
  await writeFile(areasPath, `[\n${[...others, ...picked].map((a) => `  ${JSON.stringify(a)}`).join(",\n")}\n]\n`);
  console.table(picked.map((a) => ({ name: a.name, hotels: a.hotelCount, listed: a.hotelIds?.length ?? 0, spreadKm: a.spreadKm })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
