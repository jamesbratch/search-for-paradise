import type { Place } from "./types";

/** GOV.UK (checked 30 Dec 2026): "all but essential travel to areas within 20km of the land border with Cambodia". */
export const BORDER_KM = 20;
export const THAILAND_ADVICE_URL = "https://www.gov.uk/foreign-travel-advice/thailand";

type Point = { lat: number; lng: number };
type Pier = Point & {
  /** Where its position is from. */
  source: string;
  /** The nearest point of the land border in Natural Earth's 1:10m map, and how far it is in a straight line. */
  border: Point;
  borderKm: number;
  /** The islands with boats from it: "usual" where nearly all go from here, "some" where others go from another pier. */
  islands: Record<string, "usual" | "some">;
};

const KOH_CHANG = "agoda-17023";
const KOH_KOOD = "agoda-21676";
const KOH_MAK = "agoda-21675";
const ISLANDS = [KOH_CHANG, KOH_KOOD, KOH_MAK];

/** The mainland piers for the islands of Trat, measured on 30 Dec 2026. */
export const PIERS: Record<string, Pier> = {
  "Ao Thammachat": {
    lat: 12.18752, lng: 102.3013, source: "https://www.bookaway.com/routes/thailand/trat/koh-chang-ferry",
    border: { lat: 12.178, lng: 102.692 }, borderKm: 42.5, islands: { [KOH_CHANG]: "usual" },
  },
  // Its ferry has not run since July 2024.
  Centrepoint: {
    lat: 12.19147, lng: 102.36959, source: "https://www.bookaway.com/routes/thailand/trat/center-point-pier",
    border: { lat: 12.178, lng: 102.692 }, borderKm: 35.1, islands: { [KOH_CHANG]: "some" },
  },
  // The speedboats to Koh Mak.
  "Laem Ngop (Krom Luang)": {
    lat: 12.17551, lng: 102.38715, source: "https://www.bookaway.com/routes/thailand/trat/laem-ngop-pier",
    border: { lat: 12.178, lng: 102.692 }, borderKm: 33.2, islands: { [KOH_MAK]: "some" },
  },
  // All the regular boats to Koh Kood, and the catamarans to Koh Mak.
  "Laem Sok": {
    lat: 12.04665, lng: 102.58626, source: "https://www.bookaway.com/routes/thailand/trat/laem-sok-pier",
    border: { lat: 12.124, lng: 102.709 }, borderKm: 15.9, islands: { [KOH_KOOD]: "usual", [KOH_MAK]: "some" },
  },
};

/** What to say of an island whose boats leave from a pier inside the area UK travel advice is against; null for any other place. */
export function pierNote({ id }: Pick<Place, "id">): string | null {
  const inside = Object.values(PIERS).flatMap((pier) => (pier.borderKm < BORDER_KM && pier.islands[id]) || []);
  if (!inside.length) return null;
  const boats = inside.includes("usual") ? "The usual boat leaves" : "Some boats leave";
  return `${boats} from near the Cambodian border, inside an area where UK travel advice is against all but essential travel. Check your travel insurance.`;
}

/** The same for a leg to or from the island. Between two of these islands boats go direct, not by the mainland. */
export function legPierNote(from: Pick<Place, "id">, to: Pick<Place, "id">): string | null {
  if (ISLANDS.includes(from.id) && ISLANDS.includes(to.id)) return null;
  return pierNote(to) ?? pierNote(from);
}
