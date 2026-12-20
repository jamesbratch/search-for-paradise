import { describe, expect, it } from "vitest";
import { searchCountries } from "./countries";

const names = (query: string) => searchCountries(query).map((c) => c.name);

describe("searchCountries", () => {
  it.each([
    ["philippines", "Philippines"],
    ["thai", "Thailand"],
    ["viet", "Vietnam"],
    ["indo", "Indonesia"],
    ["MALAY", "Malaysia"],
    ["burma", "Myanmar"],
    ["east timor", "Timor-Leste"],
    ["timor", "Timor-Leste"],
    ["brunei darussalam", "Brunei"],
  ])("finds %s", (query, name) => {
    expect(names(query)).toEqual([name]);
  });

  it("covers all 11 countries", () => {
    const all = ["tha", "vie", "cam", "lao", "mya", "mal", "sin", "ind", "phi", "bru", "tim"];
    expect(all.flatMap(names)).toHaveLength(11);
  });

  it("needs three letters, and does not match inside a word", () => {
    expect(names("th")).toEqual([]);
    expect(names("land")).toEqual([]);
    expect(names("phuket")).toEqual([]);
  });

  it("returns entries of kind country", () => {
    expect(searchCountries("thai")).toEqual([
      { kind: "country", countryCode: "TH", name: "Thailand" },
    ]);
  });
});
