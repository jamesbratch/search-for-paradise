import { describe, expect, it } from "vitest";
import { getPlace, isKnownPlace, placeEntries, regionPicker } from "./place-index";
import { searchPlaces } from "./place-search";
import {
  allOfLabel,
  isPickerOnly,
  pickerQuestion,
  REGIONS,
  regionTownNote,
  splitNote,
  townInRegionStop,
} from "./regions";

const ids = (query: string) => searchPlaces(query, placeEntries).map((p) => p.id);

describe("regions", () => {
  it("are the eight provinces and islands, plus the two island groups", () => {
    const names = REGIONS.map((r) => getPlace(r.id)?.name);
    expect(names).toEqual([
      "Bali",
      "Badung",
      "Lombok",
      "Gili Islands",
      "Perhentian Islands",
      "Palawan",
      "Cebu",
      "Bohol",
      "Ilocos Norte",
      "Ilocos Sur",
    ]);
  });

  it("offer only known places, never another region", () => {
    for (const region of REGIONS) {
      const picker = regionPicker(region.id)!;
      expect(picker.options.length, region.id).toBeGreaterThan(0);
      for (const option of picker.options) {
        expect(isKnownPlace(option.id)).toBe(true);
        expect(isPickerOnly(option.id), option.id).toBe(false);
      }
    }
  });

  it("let only Bali and Lombok be added as a stop", () => {
    expect(REGIONS.filter((r) => r.addable).map((r) => getPlace(r.id)!.name)).toEqual(["Bali", "Lombok"]);
    for (const id of ["agoda-16185", "agoda-4001", "agoda-16429", "agoda-720988", "agoda-390245", "agoda-717279"]) {
      expect(isPickerOnly(id)).toBe(true);
    }
    expect(isPickerOnly("agoda-17193")).toBe(false);
    expect(isPickerOnly("area-el-nido")).toBe(false);
  });

  it("leave Thai province-named towns and Batangas, Laguna, Papua, Madura and Aceh alone", () => {
    const untouched = placeEntries
      .map((e) => e.place)
      .filter((p) => /^(Krabi|Phuket|Batangas|Laguna|Papua|Madura|Aceh)/.test(p.name));
    expect(untouched.length).toBeGreaterThan(3);
    for (const place of untouched) expect(regionPicker(place.id), place.name).toBeUndefined();
  });

  it("word the question, the split note and the 'all of' choice", () => {
    expect(pickerQuestion("Palawan", "province")).toBe("Palawan is a province: where will you stay?");
    expect(pickerQuestion("Bali", "island")).toBe("Bali is an island: where will you stay?");
    expect(pickerQuestion("Gili Islands", "island group")).toBe(
      "Gili Islands is an island group: where will you stay?",
    );
    expect(pickerQuestion("Badung", "regency")).toBe("Badung is a regency: where will you stay?");
    expect(splitNote("Palawan")).toBe("Palawan is now split: pick where you’ll stay");
    expect(allOfLabel("Bali")).toBe("Not sure yet: all of Bali");
  });
});

describe("searching regions and island groups", () => {
  it("offers the Gili islands for 'Gili', 'Gilis' and 'Gili Islands'", () => {
    expect(ids("Gili")).toEqual(
      expect.arrayContaining(["area-gili-islands", "area-gili-trawangan", "area-gili-air", "area-gili-meno"]),
    );
    expect(ids("Gilis")[0]).toBe("area-gili-islands");
    expect(ids("Gili Islands")[0]).toBe("area-gili-islands");
    expect(regionPicker("area-gili-islands")!.options.map((p) => p.name)).toEqual([
      "Gili Trawangan",
      "Gili Air",
      "Gili Meno",
    ]);
  });

  it("offers both Perhentian islands", () => {
    expect(ids("Perhentian")).toEqual(
      expect.arrayContaining(["agoda-106060", "area-perhentian-besar", "area-perhentian-kecil"]),
    );
    expect(regionPicker("agoda-106060")!.options.map((p) => p.name)).toEqual([
      "Perhentian Kecil",
      "Perhentian Besar",
    ]);
  });

  it("finds Palawan as a province with its towns", () => {
    expect(ids("Palawan")[0]).toBe("agoda-16185");
    const picker = regionPicker("agoda-16185")!;
    expect(picker).toMatchObject({ kind: "province", addable: false });
    expect(picker.options.map((p) => p.name)).toEqual([
      "El Nido",
      "Coron",
      "Puerto Princesa",
      "Port Barton",
      "Long Beach (San Vicente)",
      "Nacpan Beach",
      "Busuanga (north)",
      "Sabang (Palawan)",
      "Taytay (Palawan)",
    ]);
  });

  it("offers one Mactan stop, which has replaced Lapu-Lapu City", () => {
    const cebu = regionPicker("agoda-4001")!.options.map((p) => p.id);
    expect(cebu).toContain("area-mactan-lapu-lapu");
    expect(cebu).not.toContain("agoda-175418");
    expect(getPlace("area-mactan-lapu-lapu")!.name).toBe("Mactan (Lapu-Lapu)");
    expect(isKnownPlace("agoda-175418")).toBe(false);
    for (const query of ["Mactan", "Lapu-Lapu"]) {
      expect(ids(query)[0]).toBe("area-mactan-lapu-lapu");
      expect(ids(query)).not.toContain("agoda-175418");
    }
  });

  it("no longer has San Vicente: its Port Barton hotels count for Port Barton", () => {
    expect(isKnownPlace("area-san-vicente")).toBe(false);
    expect(ids("San Vicente")[0]).toBe("area-long-beach-san-vicente");
  });

  it("offers Camotes in Cebu and Anda and Loboc in Bohol", () => {
    expect(regionPicker("agoda-4001")!.options.map((p) => p.name)).toContain("Camotes Islands");
    expect(regionPicker("agoda-16429")!.options.map((p) => p.name)).toEqual([
      "Panglao",
      "Tagbilaran",
      "Anda",
      "Loboc",
      "Carmen (Chocolate Hills)",
      "Cabilao Island",
      "Pamilacan Island",
    ]);
  });

  it("finds the new towns by name", () => {
    expect(ids("Kuta")).toEqual(expect.arrayContaining(["area-kuta", "area-kuta-lombok"]));
    expect(getPlace("area-kuta-lombok")!.name).toBe("Kuta (Lombok)");
    for (const name of ["Sanur", "Moalboal", "Vigan", "Pagudpud", "Panglao"]) {
      expect(searchPlaces(name, placeEntries)[0].name).toBe(name);
    }
  });
});

describe("a region stop and one of its towns", () => {
  const LOMBOK = "agoda-16842";
  const BALI = "agoda-17193";

  it("finds a Lombok town in a trip with all of Lombok", () => {
    expect(townInRegionStop(LOMBOK, [LOMBOK, "area-ubud", "area-gili-trawangan"])).toBe(
      "area-gili-trawangan",
    );
    expect(townInRegionStop(BALI, ["area-canggu", BALI])).toBe("area-canggu");
  });

  it("finds nothing when no stop is in the region", () => {
    expect(townInRegionStop(LOMBOK, [LOMBOK, "area-ubud"])).toBeUndefined();
    expect(townInRegionStop(BALI, [BALI])).toBeUndefined();
  });

  it("only applies to regions that can be a stop", () => {
    expect(townInRegionStop("area-ubud", ["area-ubud", "area-canggu"])).toBeUndefined();
    expect(townInRegionStop("agoda-717279", ["area-canggu"])).toBeUndefined();
  });

  it("asks before removing the region", () => {
    expect(regionTownNote("Gili Trawangan", "Lombok")).toBe(
      "Gili Trawangan is in Lombok. Remove ‘all of Lombok’?",
    );
  });
});
