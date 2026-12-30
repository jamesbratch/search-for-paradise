// SERVER ONLY. Towns to stay in on the way, or the base for an island or a day trip, that
// nobody goes to for themselves. They can be found and added, and used in routes someone
// builds, but we never suggest them: not by the AI, our own routes and ideas, nor the chips and map.

const HIDDEN: Readonly<Record<string, string>> = {
  "agoda-702248": "Tacloban City",
  "agoda-102475": "Sorsogon",
  "agoda-176409": "Masbate",
  "area-dapa": "Dapa",
  "area-daanbantayan-maya": "Daanbantayan / Maya",
  "agoda-19392": "Batam Island",
  "agoda-671622": "Jepara",
  "agoda-105999": "Kupang",
  "agoda-17772": "Sumbawa",
  "agoda-2570": "Surat Thani",
  "agoda-102464": "Ratchaburi",
  "agoda-17383": "Chumphon",
  "agoda-204500": "Chiang Khong (Chiang Rai)",
  "agoda-16089": "Phetchabun",
  "agoda-7233": "Khon Kaen",
  "agoda-19704": "Tak",
  "area-bogo": "Bogo",
  "area-concepcion-iloilo": "Concepcion (Iloilo)",
  "area-culasi": "Culasi",
  "area-hindang": "Hindang",
  "area-narra": "Narra",
};

export const hiddenTownIds = Object.keys(HIDDEN);
export const isHiddenTown = (placeId: string) => placeId in HIDDEN;
