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
  // Wave 1, 30 Dec 2026. Left out for their bridges or roads: Panaon, Calicoan, Cagraray, Cabarruyan, Pagbilao Grande.
  "agoda-513608": "romblon",
  "area-nusa-ceningan": "nusa-lembongan",
  "area-koh-yao-yai": "yao-yai",
  "area-lanta-old-town-south": "lanta",
  "area-white-sand-koh-chang": "chang",
  "area-lonely-beach-bang-bao": "chang",
  "area-lamai": "samui",
  "area-maenam": "samui",
  "area-haad-rin": "phangan",
  "area-thong-nai-pan": "phangan",
  "area-burgos-siargao": "siargao",
  "area-dapa": "siargao",
  "area-weh-island-sabang": "weh-island-sabang",
  "area-wakatobi": "wakatobi",
  "area-derawan-maratua": "derawan-maratua",
  "area-thousand-islands": "thousand-islands",
  "area-rote-nemberala": "rote-nemberala",
  "area-pamilacan-island": "pamilacan-island",
  "area-masasa-beach-tingloy": "masasa-beach-tingloy",
  "area-sibuyan-island": "sibuyan-island",
  "area-tablas-island": "tablas-island",
  "area-carabao-island": "carabao-island",
  "area-ticao-island": "ticao-island",
  "area-culion": "culion",
  "area-dumaran-island": "dumaran-island",
  "area-polillo-island": "polillo-island",
  "area-maniwaya-island": "maniwaya-island",
  "area-burias-island": "burias-island",
  "area-verde-island": "verde-island",
  "area-palaui-island": "palaui-island",
  "area-islas-de-gigantes": "islas-de-gigantes",
  "area-north-gigante-island": "islas-de-gigantes",
  "area-pamalican-island": "pamalican-island",
  "area-maripipi-island": "maripipi-island",
  "area-inampulugan-island": "inampulugan-island",
  "area-jomalig-island": "jomalig-island",
  "area-limasawa-island": "limasawa-island",
  "area-calayan-island": "calayan-island",
  "area-lubang-island": "lubang-island",
  "area-banton-island": "banton-island",
  "area-ambulong-island": "ambulong-island",
  "area-sipaway-island": "sipaway-island",
  "area-daracotan-island": "daracotan-island",
  "area-cabilao-island": "cabilao-island",
  "area-cagnipa-island": "cagnipa-island",
  "area-talim-island": "talim-island",
  "area-sumilon-island": "sumilon-island",
  "area-nalusuan-island": "nalusuan-island",
  "area-lagen-island": "lagen-island",
  "area-miniloc-island": "miniloc-island",
  "area-pangulasian-island": "pangulasian-island",
  "area-badian-island": "badian-island",
  "area-arena-island": "arena-island",
  "area-arreceffi-island": "arreceffi-island",
  "area-apo-island": "apo-island",
  "area-hundred-islands": "hundred-islands",
  "area-floral-island": "floral-island",
  "area-noanoa-island": "noanoa-island",
  "area-flower-island": "flower-island",
  "area-cauayan-island": "cauayan-island",
  "area-dimakya-island": "dimakya-island",
  "area-sangat-island": "sangat-island",
  "area-discovery-island-decanituan": "decanituan",
  "area-chindonan-island": "chindonan-island",
  "area-naglayan-island": "naglayan-island",
  "area-bulalacao-island-coron": "bulalacao-island-coron",
  "area-borawan-island": "borawan-island",
  "area-kalanggaman-island": "kalanggaman-island",
  "area-koh-larn": "koh-larn",
  "area-koh-si-chang": "koh-si-chang",
  "area-koh-mook": "koh-mook",
  "area-bunaken": "bunaken",
  "area-don-det": "don-det",
  "area-digyo-island": "cuatro-islas",
  "area-cuatro-islas": "cuatro-islas",
  "area-olango-island": "olango-island",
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
