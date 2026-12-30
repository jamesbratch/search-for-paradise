import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { distanceKm } from "@/lib/geo";
import { legTransport } from "@/lib/leg-transport";
import { buildLeg } from "@/lib/legs";
import { BORDER_KM, legPierNote, pierNote, PIERS } from "@/lib/piers";
import { getPlace } from "@/lib/place-index";
import { transportFor } from "@/lib/transport";
import { LegCardView } from "./LegCardView";
import { StopCard } from "./StopCard";

const BANGKOK = "agoda-9395";
const CHANG = "agoda-17023";
const KOOD = "agoda-21676";
const MAK = "agoda-21675";
const USUAL =
  "The usual boat leaves from near the Cambodian border, inside an area where UK travel advice is against all but essential travel. Check your travel insurance.";
const SOME = USUAL.replace("The usual boat leaves", "Some boats leave");
const LINK = 'href="https://www.gov.uk/foreign-travel-advice/thailand"';

const noop = () => {};
const card = (id: string) =>
  renderToStaticMarkup(
    <StopCard number={1} place={getPlace(id)!} nights={3} dates={{ checkIn: "2027-02-01", checkOut: "2027-02-04" }} hotelsHref="/trip/hotels" isFirst isLast onChangeNights={noop} onMove={noop} onRemove={noop} />,
  );
const leg = (from: string, to: string) => {
  const built = buildLeg({ from: getPlace(from)!, to: getPlace(to)!, fromTransport: transportFor(from), toTransport: transportFor(to), date: "2027-02-01" });
  return renderToStaticMarkup(<LegCardView leg={built} transport={legTransport({ leg: built })} />);
};

describe("the piers for the islands of Trat", () => {
  it("are as far from the border as measured; only Laem Sok is inside 20 km", () => {
    for (const [name, pier] of Object.entries(PIERS)) expect(Math.abs(distanceKm(pier, pier.border) - pier.borderKm), name).toBeLessThan(0.15);
    expect(BORDER_KM).toBe(20);
    expect(Object.keys(PIERS).filter((name) => PIERS[name].borderKm < BORDER_KM)).toEqual(["Laem Sok"]);
    for (const id of Object.values(PIERS).flatMap((p) => Object.keys(p.islands))) expect(getPlace(id)?.countryCode).toBe("TH");
  });

  it("give Koh Kood the note, Koh Mak one for some of its boats, and Koh Chang and the rest none", () => {
    expect(getPlace(KOOD)!.name).toBe("Koh Kood");
    expect(pierNote({ id: KOOD })).toBe(USUAL);
    expect(pierNote({ id: MAK })).toBe(SOME);
    for (const id of [CHANG, BANGKOK, "agoda-17798", "koh-lipe"]) expect(pierNote({ id }), id).toBeNull();
  });

  it("is on the trip card, with GOV.UK's page", () => {
    for (const [id, note] of [[KOOD, USUAL], [MAK, SOME]]) {
      expect(card(id)).toContain(note);
      expect(card(id)).toContain(LINK);
    }
    expect(card(CHANG)).not.toMatch(/Cambodian border|gov\.uk/);
  });

  it("is on the leg card to and from the mainland, but not between the islands", () => {
    for (const html of [leg(BANGKOK, KOOD), leg(KOOD, BANGKOK)]) {
      expect(html).toContain(USUAL);
      expect(html).toContain(LINK);
    }
    expect(leg("agoda-17798", MAK)).toContain(SOME);
    for (const html of [leg(BANGKOK, CHANG), leg(CHANG, KOOD), leg(KOOD, MAK)]) expect(html).not.toMatch(/Cambodian border|gov\.uk/);
    expect(legPierNote({ id: KOOD }, { id: BANGKOK })).toBe(USUAL);
  });
});
