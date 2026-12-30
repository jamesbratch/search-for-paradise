// Provinces, big islands and island groups that are too large to be one stop.
// Searching one asks "where will you stay?" and offers its towns and areas instead.
// Plain data, safe for the browser.

export type RegionKind = "province" | "island" | "regency" | "island group";

export type Region = {
  /** The place id the region already has (an Agoda city or a retired area). */
  id: string;
  kind: RegionKind;
  /**
   * True for Bali and Lombok only: "Not sure yet: all of Bali" adds the region
   * itself as a stop. Other regions can never be a stop.
   */
  addable: boolean;
  /** Where to stay instead, best known first. Every id must be a known place. */
  optionIds: string[];
  /** Other names to find it by, e.g. "Gilis". */
  aliases?: string[];
};

const BALI_SOUTH = [
  "area-kuta",
  "area-seminyak",
  "area-canggu",
  "area-jimbaran",
  "area-nusa-dua",
  "area-uluwatu",
];

export const REGIONS: Region[] = [
  {
    id: "agoda-17193", // Bali
    kind: "island",
    addable: true,
    optionIds: [
      "area-ubud",
      ...BALI_SOUTH,
      "area-sanur",
      "area-nusa-penida",
      "area-nusa-lembongan",
      "area-amed",
      "area-lovina",
      "area-sidemen",
      "area-munduk",
      "area-nusa-ceningan",
      "area-kintamani-mt-batur",
      "area-tegallalang",
      "area-bedugul",
      "area-jatiluwih-penebel",
      "area-candidasa",
      "area-padang-bai",
      "area-tulamben-kubu",
      "area-pemuteran",
      "area-keramas",
      "area-tabanan-coast-kedungu-tanah-lot",
      "area-balian",
      "area-medewi",
    ],
  },
  {
    id: "agoda-717279", // Badung: the regency of south Bali's beach towns
    kind: "regency",
    addable: false,
    optionIds: BALI_SOUTH,
  },
  {
    id: "agoda-16842", // Lombok
    kind: "island",
    addable: true,
    optionIds: [
      "area-kuta-lombok",
      "area-senggigi",
      "area-gili-trawangan",
      "area-gili-air",
      "area-gili-meno",
      "area-selong-belanak",
      "area-gerupuk",
      "area-ekas",
      "area-sembalun",
      "area-senaru",
      "area-tetebatu",
      "area-sekotong-gili-gede",
    ],
  },
  {
    id: "area-gili-islands", // retired: now one stop per island
    kind: "island group",
    addable: false,
    optionIds: ["area-gili-trawangan", "area-gili-air", "area-gili-meno"],
    aliases: ["Gilis", "Gili"],
  },
  {
    id: "agoda-106060", // Perhentian Islands
    kind: "island group",
    addable: false,
    optionIds: ["area-perhentian-kecil", "area-perhentian-besar"],
  },
  {
    id: "agoda-16185", // Palawan
    kind: "province",
    addable: false,
    optionIds: [
      "area-el-nido",
      "area-coron",
      "area-puerto-princesa",
      "area-port-barton",
      "area-long-beach-san-vicente",
      "area-nacpan-beach",
      "area-busuanga-north",
      "area-sabang-palawan",
      "area-taytay-palawan",
    ],
  },
  {
    id: "agoda-4001", // Cebu
    kind: "province",
    addable: false,
    optionIds: [
      "area-cebu-city",
      "area-mactan-lapu-lapu",
      "area-moalboal",
      "area-oslob",
      "area-malapascua",
      "area-bantayan-island",
      "area-camotes-islands",
      "area-badian-kawasan",
      "area-alegria",
      "area-boljoon-dalaguete",
      "area-santander",
      "area-olango-island",
      "area-daanbantayan-maya",
      "area-bogo",
    ],
  },
  {
    id: "agoda-16429", // Bohol
    kind: "province",
    addable: false,
    optionIds: ["area-panglao", "area-tagbilaran", "area-anda", "area-loboc", "area-carmen-chocolate-hills", "area-cabilao-island", "area-pamilacan-island"],
  },
  {
    id: "agoda-720988", // Ilocos Norte
    kind: "province",
    addable: false,
    optionIds: ["area-laoag", "area-pagudpud", "area-paoay"],
  },
  {
    id: "agoda-390245", // Ilocos Sur
    kind: "province",
    addable: false,
    optionIds: ["area-vigan"],
  },
];

/**
 * Places replaced by another, old id to new. Agoda's "Lapu-Lapu City" (17 hotels)
 * is now the area "Mactan (Lapu-Lapu)", with the Cebu hotels on Mactan too. Older
 * trip links open the new stop. Towns Agoda lists twice are one place, the listing with
 * more hotels, which shows the other's hotels too.
 */
export const MOVED_PLACES: Readonly<Record<string, string>> = {
  "agoda-175418": "area-mactan-lapu-lapu",
  "agoda-512911": "agoda-512930", // Pagadian, 1.5 km from Pagadian City
  "agoda-716262": "agoda-212144", // Tanjong Malim (Selangor), 4 km from Tanjong Malim (Perak)
};

/** What a town listed twice is called now that it is one place, and one Agoda misspells. */
export const MERGED_NAMES: Readonly<Record<string, string>> = {
  "agoda-512930": "Pagadian",
  "agoda-212144": "Tanjong Malim",
  "agoda-710778": "Pangkalan Bun", // Agoda's "Pangkalanbuun"
  "agoda-728042": "Pandan (Antique)", // not Pandan Island
  "agoda-702139": "Naval (Biliran)"
};

/** The id a place has now: its own, or its replacement's. */
export const currentPlaceId = (id: string) => MOVED_PLACES[id] ?? id;

const byId = new Map(REGIONS.map((region) => [region.id, region]));

export const regionOf = (placeId: string): Region | undefined => byId.get(placeId);

/** A region that can never be a stop: searching it only offers its towns. */
export const isPickerOnly = (placeId: string) => byId.get(placeId)?.addable === false;

/** "Palawan is a province: where will you stay?" */
export const pickerQuestion = (name: string, kind: RegionKind) =>
  `${name} is ${kind.startsWith("island") ? "an" : "a"} ${kind}: where will you stay?`;

/** On a stop from an older link: "Palawan is now split: pick where you'll stay". */
export const splitNote = (name: string) => `${name} is now split: pick where you’ll stay`;

/** "Not sure yet: all of Bali" */
export const allOfLabel = (name: string) => `Not sure yet: all of ${name}`;

/**
 * For a stop at a whole region ("all of Bali"): the first other stop that is one
 * of its towns, if the trip has one. Only Bali and Lombok can be stops.
 */
export function townInRegionStop(
  regionId: string,
  stopIds: string[],
): string | undefined {
  const region = byId.get(regionId);
  if (!region?.addable) return undefined;
  return stopIds.find((id) => region.optionIds.includes(id));
}

/** "Gili Trawangan is in Lombok. Remove ‘all of Lombok’?" */
export const regionTownNote = (town: string, region: string) =>
  `${town} is in ${region}. Remove ‘all of ${region}’?`;
