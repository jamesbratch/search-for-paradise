import { describe, expect, it } from "vitest";
import { harbourIds, needsRoadToHarbour } from "./harbours";
import { buildLeg } from "./legs";
import { boatTierText, legTransport } from "./leg-transport";
import { getPlace } from "./place-index";
import { transportFor } from "./transport";

const text = (from: string, to: string) => {
  const leg = buildLeg({ from: getPlace(from)!, to: getPlace(to)!, fromTransport: transportFor(from), toTransport: transportFor(to), date: "2027-02-06" });
  const transport = legTransport({ leg });
  expect(transport.tier, `${from} ${to}`).toBe("boat");
  return boatTierText(transport);
};
const BOAT_AND_VAN = "Boat + van · check locally or search 12Go";
const BOAT = "Usually by boat · check locally or search 12Go";
const [GILI_T, GILI_AIR, KUTA_LOMBOK] = ["area-gili-trawangan", "area-gili-air", "area-kuta-lombok"];

describe("a boat leg with a road to the harbour", () => {
  it("says boat and van between mainland Lombok and each Gili, both ways", () => {
    for (const gili of [GILI_T, "area-gili-meno", GILI_AIR]) {
      for (const lombok of [KUTA_LOMBOK, "area-senggigi", "area-senaru", "agoda-16842"]) {
        expect(text(lombok, gili)).toBe(BOAT_AND_VAN);
        expect(text(gili, lombok)).toBe(BOAT_AND_VAN);
      }
    }
  });

  it.each([
    ["area-sanur", KUTA_LOMBOK],
    ["area-ubud", "area-nusa-penida"],
    ["area-cebu-city", "area-malapascua"],
    ["agoda-1622", "agoda-18874"], // Manila to Puerto Galera
    ["krabi-ao-nang", "koh-lanta"],
    ["agoda-8584", "agoda-17222"], // Pattaya to Koh Samet
    ["agoda-18913", "agoda-711920"], // Kampot to Koh Rong
    ["agoda-2758", "agoda-17243"], // Hanoi to Cat Ba
  ])("says so from %s to %s", (from, to) => expect(text(from, to)).toBe(BOAT_AND_VAN));

  it.each([
    [GILI_T, GILI_AIR],
    ["area-sanur", "area-nusa-penida"],
    ["area-sanur", GILI_T],
    ["area-amed", GILI_T],
    ["phuket", "koh-phi-phi"],
    ["krabi-ao-nang", "area-railay"],
    ["agoda-17198", "agoda-17402"], // Koh Samui to Koh Pha-ngan
    ["agoda-17331", "agoda-711920"], // Sihanoukville to Koh Rong
    ["area-cebu-city", "area-tagbilaran"],
  ])("leaves %s to %s as by boat", (from, to) => expect(text(from, to)).toBe(BOAT));

  it("names only places we have", () => {
    for (const id of harbourIds) expect(getPlace(id), id).toBeDefined();
    expect(needsRoadToHarbour({ id: "agoda-1" }, { id: "agoda-2" })).toBe(false);
  });
});
