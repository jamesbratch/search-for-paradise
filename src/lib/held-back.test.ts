import { describe, expect, it } from "vitest";
import { heldBackIds, heldBackIn, isHeldBack } from "./held-back";
import { getPlace, placeEntries } from "./place-index";
import { buildCandidates } from "./suggest/candidates";
import { tagsOf } from "./suggest/place-tags";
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

  it("leave out what GOV.UK doesn't name: Yangon, Hat Yai, Siem Reap, and all of Laos and Timor-Leste", () => {
    expect(["agoda-16599", "agoda-9312", "agoda-16917"].filter(isHeldBack)).toEqual([]);
    expect([...heldBackIn("LA"), ...heldBackIn("TL")]).toEqual([]);
  });
});
