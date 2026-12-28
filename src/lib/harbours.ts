import type { Place } from "./types";

// Legs with a boat where getting to or from the harbour by road is a normal part of the
// trip. Checked by hand (Dec 2026) for the traveller places only: any other leg is left as
// "by boat", which claims nothing about the road.

/** No boat of any kind leaves from the place itself: every boat trip has a road part. */
const AWAY_FROM_HARBOUR: ReadonlySet<string> = new Set([
  // Lombok: the Gilis' boats use Bangsal; Bali's use Bangsal, Senggigi or Lembar.
  "agoda-16842", // Lombok
  "agoda-734825", // Peresak
  "area-kuta-lombok",
  "area-senggigi",
  "area-selong-belanak",
  "area-gerupuk",
  "area-ekas",
  "area-sembalun",
  "area-senaru",
  // Bali: boats leave from Sanur, Padang Bai, Serangan, Amed and Gilimanuk.
  "agoda-17193", // Bali
  "agoda-717279", // Badung
  "area-ubud",
  "area-canggu",
  "area-seminyak",
  "area-kuta",
  "area-jimbaran",
  "area-nusa-dua",
  "area-uluwatu",
  "area-sidemen",
  "area-munduk",
  "area-lovina",
  // Java: Ketapang harbour is north of Banyuwangi.
  "agoda-106065", // Banyuwangi
  "agoda-716194", // Bromo
  // Thailand
  "agoda-105996", // Khao Sok
  "agoda-17191", // Khao Lak
  "agoda-9395", // Bangkok
  "agoda-17704", // Ayutthaya
  "agoda-17005", // Khao Yai
  "agoda-17019", // Hua Hin / Cha-am
  "agoda-8584", // Pattaya, by way of Ban Phe or Trat
  // Cambodia: boats to Koh Rong leave from Sihanoukville.
  "agoda-18913", // Kampot
  "agoda-18910", // Kep
  "agoda-4816", // Phnom Penh
  // Malaysia
  "agoda-1399", // Cameron Highlands
  "agoda-15523", // Ipoh
  // Vietnam
  "agoda-2758", // Hanoi
  "agoda-17245", // Ninh Bình
  // Philippines
  "area-loboc",
  "area-anda",
  "area-moalboal",
  "area-nacpan-beach",
  "area-port-barton",
  "area-long-beach-san-vicente",
]);

const CEBU = ["area-cebu-city", "area-mactan-lapu-lapu"];
const GULF = ["agoda-17198", "agoda-17402", "agoda-17389"]; // Koh Samui, Koh Pha-ngan, Koh Tao
const KRABI = ["krabi-ao-nang", "area-railay"];

/** Between a place in the first list and one in the second, though other boats go from its own shore. */
const BY_WAY_OF_ANOTHER_HARBOUR: [string[], string[]][] = [
  [CEBU, ["area-bantayan-island", "area-malapascua"]], // Hagnaya and Maya, in the north of Cebu
  [CEBU, ["area-panglao"]], // Tagbilaran
  [["agoda-1622"], ["agoda-18874"]], // Manila to Puerto Galera, by way of Batangas
  [KRABI, GULF], // Across to Donsak or Surat Thani
  [["krabi-ao-nang"], ["koh-lanta"]], // A van that takes the car ferry
  [["agoda-17243"], ["agoda-17182"]], // Cat Ba town is across its island from Hạ Long's ferry
  [["area-amed"], ["area-nusa-penida", "area-nusa-lembongan"]], // Padang Bai or Sanur
];

/** Whether a boat trip between them normally has a road part too. */
export function needsRoadToHarbour(a: Pick<Place, "id">, b: Pick<Place, "id">): boolean {
  if (AWAY_FROM_HARBOUR.has(a.id) || AWAY_FROM_HARBOUR.has(b.id)) return true;
  return BY_WAY_OF_ANOTHER_HARBOUR.some(
    ([x, y]) => (x.includes(a.id) && y.includes(b.id)) || (x.includes(b.id) && y.includes(a.id)),
  );
}

export const harbourIds = [...AWAY_FROM_HARBOUR, ...BY_WAY_OF_ANOTHER_HARBOUR.flat(2)];
