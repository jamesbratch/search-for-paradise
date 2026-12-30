import type { Place } from "./types";

/**
 * Places reached only by boat, though another place is under LOCAL_TRIP_KM away: no taxi
 * goes there. Places on one island share a key. Checked by hand (Dec 2026) over every
 * pair of places that close; islands with a bridge (Mactan, Panglao, Penang) are left out,
 * and so are the large ones with roads and towns of their own (Bali, Lombok, Cebu).
 */
const BOAT_ONLY: Record<string, string> = {
  // Thailand. Railay is on the mainland, but cliffs cut it off by road.
  "area-railay": "railay",
  "area-koh-yao-noi": "yao-noi",
  "area-koh-ngai": "ngai",
  "area-koh-libong": "libong",
  "koh-phi-phi": "phi-phi",
  "agoda-106088": "jum",
  "koh-lanta": "lanta",
  "koh-lipe": "lipe",
  "agoda-17198": "samui",
  "agoda-17402": "phangan",
  "agoda-17222": "samet",
  "agoda-21676": "kood",
  "agoda-21675": "mak",
  "agoda-17389": "tao",
  "agoda-17023": "chang",
  "agoda-292835": "phayam",
  // Indonesia
  "area-nusa-penida": "nusa-penida",
  "area-nusa-lembongan": "nusa-lembongan",
  "area-gili-trawangan": "gili-trawangan",
  "area-gili-meno": "gili-meno",
  "area-gili-air": "gili-air",
  "area-gili-islands": "gili-islands",
  "agoda-512968": "samosir",
  // Philippines
  "agoda-15903": "boracay",
  "agoda-711797": "guimaras",
  "area-malapascua": "malapascua",
  "area-bantayan-island": "bantayan",
  "area-camotes-islands": "camotes",
  "agoda-102326": "siquijor",
  "agoda-18041": "siargao",
  "area-pacifico": "siargao",
  // Malaysia
  "area-perhentian-besar": "perhentian-besar",
  "area-perhentian-kecil": "perhentian-kecil",
  "agoda-106060": "perhentian-islands",
  "agoda-17187": "pangkor",
  "agoda-16928": "langkawi",
  "agoda-16012": "tioman",
  "agoda-21299": "redang",
  // Vietnam. Can Gio is across the bay from Vung Tau.
  "agoda-17243": "cat-ba",
  "agoda-215135": "cham-islands",
  "agoda-88775": "can-gio",
  "agoda-17188": "phu-quoc",
  "agoda-105652": "con-dao",
  // Cambodia
  "agoda-711920": "koh-rong",
  "agoda-710566": "koh-rong-sanloem",
};

/** Whether water lies between them that no road crosses. Only for places close together. */
export const needsBoat = (a: Pick<Place, "id">, b: Pick<Place, "id">) => BOAT_ONLY[a.id] !== BOAT_ONLY[b.id];

export const boatOnlyIds = Object.keys(BOAT_ONLY);

/** On the list for the water beside them, but a road does reach them another way. */
const ALSO_BY_ROAD = new Set(["agoda-88775", "agoda-512968"]); // Can Gio, Samosir

const isCutOff = (place: Pick<Place, "id">) => place.id in BOAT_ONLY && !ALSO_BY_ROAD.has(place.id);

/** Whether a trip by land between them, however long, must include a boat. */
export const crossesWater = (a: Pick<Place, "id">, b: Pick<Place, "id">) =>
  needsBoat(a, b) && (isCutOff(a) || isCutOff(b));
