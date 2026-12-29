import { describe, expect, it } from "vitest";
import { adviceFor, heldBackIds, heldBackIn, isHeldBack } from "./held-back";
import { buildLeg } from "./legs";
import { getPlace, placeEntries } from "./place-index";
import { buildCandidates } from "./suggest/candidates";
import { tagsOf } from "./suggest/place-tags";
import { nearbyPlaces, suggestPlaces } from "./suggest-places";
import { REGIONS } from "./regions";
import { searchPlaces } from "./place-search";
import { transportFor } from "./transport";
import type { CountryCode } from "./types";

const COUNTRIES = ["TH", "VN", "KH", "LA", "MM", "MY", "SG", "ID", "PH", "BN", "TL"] as const satisfies CountryCode[];

describe("places held back for travel advice", () => {
  it("are real places, under their own names and countries", () => {
    for (const countryCode of COUNTRIES) {
      for (const { id, name } of heldBackIn(countryCode)) expect(getPlace(id)).toMatchObject({ name, countryCode });
    }
    expect(COUNTRIES.flatMap((c) => heldBackIn(c))).toHaveLength(heldBackIds.length);
  });

  it("are never in the list sent to the AI, nor tagged for our own routes and ideas", () => {
    const sent = COUNTRIES.flatMap((c) => buildCandidates(c, placeEntries).map((p) => p.id));
    expect(sent.length).toBeGreaterThan(300);
    expect(sent.filter(isHeldBack)).toEqual([]);
    expect(heldBackIds.filter((id) => tagsOf(id).length > 0)).toEqual([]);
  });

  it("include every place on Mindanao, but not Siargao, Camiguin or Pacifico", () => {
    const mindanao = placeEntries.filter((e) => transportFor(e.place.id).landmass === "mindanao").map((e) => e.place.id);
    expect(mindanao.length).toBeGreaterThan(20);
    expect(mindanao.filter((id) => !isHeldBack(id))).toEqual([]);
    expect(["agoda-18041", "agoda-105961", "area-pacifico"].filter(isHeldBack)).toEqual([]);
  });

  it("include the ones the AI used to be offered", () => {
    // Davao, Cagayan de Oro, General Santos, Betong, Mandalay, Trat, Sa Kaeo, Semporna.
    for (const id of ["agoda-9360", "agoda-18869", "agoda-172137", "agoda-213453", "agoda-9299", "agoda-17798", "agoda-512735", "agoda-106021"]) {
      expect(isHeldBack(id), id).toBe(true);
    }
  });

  it("are never among the chips, the map's places to add or a region's towns", () => {
    const chips = [suggestPlaces(placeEntries, []), ...placeEntries.map(({ place }) => suggestPlaces(placeEntries, [place]))];
    expect(chips.flatMap((c) => c.places).filter(({ place }) => isHeldBack(place.id))).toEqual([]);
    expect(REGIONS.flatMap((r) => [r.id, ...r.optionIds]).filter(isHeldBack)).toEqual([]);
  });

  it("can still be searched for, and carry what GOV.UK says", () => {
    const [davao] = searchPlaces("Davao City", placeEntries);
    expect(davao).toMatchObject({ name: "Davao City", advice: { level: "all-but-essential", url: "https://www.gov.uk/foreign-travel-advice/philippines" } });
    expect(heldBackIds.every((id) => getPlace(id)!.advice)).toBe(true);
    expect(placeEntries.filter((e) => e.place.advice)).toHaveLength(heldBackIds.length);
    const levels = (level: string) => heldBackIds.filter((id) => adviceFor(id)!.level === level).map((id) => getPlace(id)!.name);
    expect(levels("all").sort()).toEqual([
      "Cotabato City", "Dapitan City", "Dipolog", "General Santos City", "Iligan City", "Kidapawan City", "Koronadal City", "Ngapali", "Ozamiz City", "Pagadian", "Polomolok", "Zamboanga City",
    ]);
    expect(heldBackIds.filter((id) => adviceFor(id)!.partly).map((id) => getPlace(id)!.name).sort()).toEqual(["Sa Kaeo", "Semporna", "Trat"]);
  });

  it("don't take Koh Chang, Koh Kood and Koh Mak with Trat: still offered, with their ways there", () => {
    const [chang, kood, mak] = ["agoda-17023", "agoda-21676", "agoda-21675"].map((id) => getPlace(id)!);
    expect([chang, kood, mak].map((p) => p.advice)).toEqual([undefined, undefined, undefined]);
    const near = nearbyPlaces(placeEntries, [chang]).map((s) => s.place.id);
    expect(near).toEqual(expect.arrayContaining([kood.id, mak.id]));
    expect(near).not.toContain("agoda-17798");
    expect(buildCandidates("TH", placeEntries).map((c) => c.id)).toEqual(expect.arrayContaining([chang.id, kood.id]));
    const bangkok = getPlace("agoda-9395")!;
    for (const to of [chang, kood, mak]) {
      const leg = buildLeg({ from: bangkok, to, fromTransport: transportFor(bangkok.id), toTransport: transportFor(to.id), date: "2027-02-01" });
      expect(leg.flight, to.name).not.toBeNull();
    }
  });

  it("leave out what GOV.UK doesn't name: Yangon, Hat Yai, Siem Reap, and all of Laos and Timor-Leste", () => {
    expect(["agoda-16599", "agoda-9312", "agoda-16917"].filter(isHeldBack)).toEqual([]);
    expect([...heldBackIn("LA"), ...heldBackIn("TL")]).toEqual([]);
  });
});
