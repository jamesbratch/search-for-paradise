// Which piece of land each place and airport is on: src/data/landmasses.json, for "is
// there a road?" (src/lib/legs.ts). From Natural Earth's 1:10m coastlines (public
// domain): npm run build:landmasses, or with local copies: -- land.geojson minor.geojson

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";
const FILES = ["ne_10m_land.geojson", "ne_10m_minor_islands.geojson"];
/** Southeast Asia, west, south, east, north. */
const AREA = [90, -13, 145, 30];

/** The large pieces of land, each named by a point well inside it. */
const NAMED = {
  mainland: [100.5, 15.5],
  java: [107.6, -7.0],
  sumatra: [101.5, -0.5],
  borneo: [114, 0.5],
  sulawesi: [120.0, -3.0],
  papua: [138, -4],
  luzon: [121.0, 15.5],
  mindanao: [125, 7.8],
  bali: [115.2, -8.4],
  lombok: [116.4, -8.6],
  flores: [121.0, -8.7],
  negros: [122.9, 10.2],
  panay: [122.5, 11.2],
  cebu: [123.7, 10.3],
  palawan: [118.6, 9.6],
  bohol: [124.2, 9.85],
};

/**
 * By hand: a bridge joins it to the land named, or the coastline is too coarse to put
 * the point on its own land. Checked December 2026 over every place and airport.
 */
export const BY_HAND = {
  // Bridges and causeways
  phuket: "mainland", HKT: "mainland",
  "area-patong": "mainland", "area-kata": "mainland", "area-karon": "mainland",
  "area-kamala": "mainland", "area-surin-beach": "mainland", "area-bang-tao-cherngtalay": "mainland",
  "area-rawai-nai-harn": "mainland", "area-nai-yang-mai-khao-nai-thon": "mainland",
  "agoda-16087": "mainland", PEN: "mainland", // Penang
  "agoda-4064": "mainland", SIN: "mainland", XSP: "mainland", // Singapore
  "agoda-17182": "mainland", // Hạ Long
  "agoda-220089": "mainland", // Cat Hai
  "agoda-17190": "mainland", // Vung Tau
  "agoda-88775": "mainland", // Can Gio, by car ferry
  VDO: "mainland", // Van Don
  "agoda-713202": "java", // Madura
  "area-mactan-lapu-lapu": "cebu", CEB: "cebu",
  "area-panglao": "bohol", "agoda-16429": "bohol", TAG: "bohol",
  // San Juanico bridge, Leyte to Samar, and the one to Biliran
  "agoda-702248": "leyte-samar", "agoda-178025": "leyte-samar", "agoda-728034": "leyte-samar",
  "agoda-168924": "leyte-samar", "agoda-256218": "leyte-samar", "agoda-702289": "leyte-samar",
  "agoda-702139": "leyte-samar", "agoda-702265": "leyte-samar",
  // Panaon, Calicoan: bridges too
  "area-allen-northern-samar": "leyte-samar", "area-calicoan-island-guiuan": "leyte-samar", "area-hindang": "leyte-samar",
  "area-panaon-island": "leyte-samar",
  "area-cagraray-island": "luzon", "area-cabarruyan-island-anda-pangasinan": "luzon", "area-pagbilao-grande": "luzon",
  TAC: "leyte-samar", OMC: "leyte-samar", CYP: "leyte-samar", CRM: "leyte-samar",
  // Off the coarse coastline
  "agoda-102461": "mainland", // Phang Nga
  "agoda-709097": "luzon", // Bacacay
  "area-koh-yao-noi": "koh-yao-noi",
  "area-koh-ngai": "koh-ngai",
  "area-koh-libong": "koh-libong",
  "agoda-17222": "koh-samet",
  "agoda-106088": "koh-jum",
  "area-malapascua": "malapascua",
  "area-nusa-lembongan": "nusa-lembongan",
  "area-gili-trawangan": "gili-trawangan", "area-gili-meno": "gili-meno", "area-gili-air": "gili-air", "area-gili-islands": "gili-islands",
  "area-perhentian-besar": "perhentian-besar", "area-perhentian-kecil": "perhentian-kecil",
  "agoda-734945": "saukabu",
  "agoda-513608": "romblon", // the coastline has only Tablas beside it
  "area-nusa-ceningan": "nusa-lembongan", // by the yellow bridge
  "area-mulu": "mulu", MZV: "mulu", // on Borneo, but no road goes there
  "area-sipaway-island": "sipaway-island", "area-daracotan-island": "daracotan-island", "area-cabilao-island": "cabilao-island",
  "area-cagnipa-island": "cagnipa-island", "area-talim-island": "talim-island", "area-sumilon-island": "sumilon-island",
  "area-nalusuan-island": "nalusuan-island", "area-lagen-island": "lagen-island", "area-miniloc-island": "miniloc-island",
  "area-pangulasian-island": "pangulasian-island", "area-badian-island": "badian-island", "area-arena-island": "arena-island",
  "area-arreceffi-island": "arreceffi-island", "area-apo-island": "apo-island", "area-hundred-islands": "hundred-islands",
  "area-floral-island": "floral-island", "area-noanoa-island": "noanoa-island", "area-flower-island": "flower-island",
  "area-cauayan-island": "cauayan-island", "area-dimakya-island": "dimakya-island", "area-sangat-island": "sangat-island",
  "area-discovery-island-decanituan": "decanituan", "area-chindonan-island": "chindonan-island", "area-naglayan-island": "naglayan-island",
  "area-bulalacao-island-coron": "bulalacao-island-coron", "area-borawan-island": "borawan-island", "area-kalanggaman-island": "kalanggaman-island",
  "area-koh-larn": "koh-larn", "area-koh-si-chang": "koh-si-chang", "area-koh-mook": "koh-mook",
  "area-bunaken": "bunaken", "area-don-det": "don-det", "area-digyo-island": "cuatro-islas",
  "area-cuatro-islas": "cuatro-islas", "area-olango-island": "olango-island",
};

const inRing = (ring, x, y) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** Degrees from a point to a ring's nearest edge, longitude scaled to latitude. */
function distanceTo(ring, x, y) {
  const k = Math.cos((y * Math.PI) / 180);
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = [(ring[i - 1][0] - x) * k, ring[i - 1][1] - y];
    const [dx, dy] = [(ring[i][0] - x) * k - ax, ring[i][1] - y - ay];
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** The outer coastlines in GeoJSON files that touch the area, lakes left out. */
export const coastlines = (collections) =>
  collections
    .flatMap((c) => c.features)
    .flatMap(({ geometry: g }) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates))
    .map(([ring]) => {
      const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
      return { ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    })
    .filter(({ box }) => box[0] < AREA[2] && box[2] > AREA[0] && box[1] < AREA[3] && box[3] > AREA[1]);

/** The land a point is on, or the nearest one within about 40 km when it is off the coarse coast. */
export function landAt(lands, lng, lat) {
  const near = (margin) =>
    lands.filter(({ box }) => lng >= box[0] - margin && lng <= box[2] + margin && lat >= box[1] - margin && lat <= box[3] + margin);
  const on = near(0).find(({ ring }) => inRing(ring, lng, lat));
  if (on) return on;
  return near(0.4)
    .map((land) => ({ land, d: distanceTo(land.ring, lng, lat) }))
    .sort((a, b) => a.d - b.d)[0]?.land;
}

/** Point id → land name: by hand, a large land's, or else that of the first point found on it. */
export function nameLands(lands, points) {
  const names = new Map(Object.entries(NAMED).map(([name, [lng, lat]]) => [landAt(lands, lng, lat), name]));
  return Object.fromEntries(
    points.map(({ id, lng, lat }) => {
      if (BY_HAND[id]) return [id, BY_HAND[id]];
      const land = landAt(lands, lng, lat);
      if (land && !names.has(land)) names.set(land, `isle-${id}`);
      return [id, names.get(land) ?? `isle-${id}`];
    }),
  );
}

const read = async (relative) => JSON.parse(await readFile(new URL(relative, import.meta.url), "utf8"));

async function main() {
  const local = process.argv.slice(2);
  const files = await Promise.all(
    FILES.map(async (file, i) => (local[i] ? JSON.parse(await readFile(local[i], "utf8")) : (await fetch(SOURCE + file)).json())),
  );
  const places = [...(await read("../src/data/destinations.json")), ...(await read("../src/data/places.json")), ...(await read("../src/data/areas.json"))];
  const far = Object.values(await read("../src/data/far-airports.json")).flat();
  const airports = [...new Map(far.map((a) => [a.iata, { id: a.iata, lat: a.lat, lng: a.lng }])).values()];
  const lands = coastlines(files);
  const result = { places: nameLands(lands, places), airports: nameLands(lands, airports) };
  // Airports on an unnamed island take the name its places have.
  const byLand = new Map(places.map((p) => [landAt(lands, p.lng, p.lat), result.places[p.id]]));
  for (const a of airports) if (result.airports[a.id].startsWith("isle-")) result.airports[a.id] = byLand.get(landAt(lands, a.lng, a.lat)) ?? result.airports[a.id];
  const lines = (object) => Object.entries(object).sort(([a], [b]) => a.localeCompare(b)).map(([id, land]) => `  ${JSON.stringify(id)}: ${JSON.stringify(land)}`).join(",\n");
  await writeFile(
    fileURLToPath(new URL("../src/data/landmasses.json", import.meta.url)),
    `{\n "places": {\n${lines(result.places)}\n },\n "airports": {\n${lines(result.airports)}\n }\n}\n`,
  );
  console.log(`${places.length} places and ${airports.length} airports on ${new Set([...Object.values(result.places), ...Object.values(result.airports)]).size} pieces of land`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
