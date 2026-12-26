import { describe, expect, it } from "vitest";
import { flightEndsFor, transportFor } from "../transport";
import { flightEnds } from "./airports";

const codes = (placeId: string) => flightEndsFor(placeId).map((end) => `${end.code}: ${end.airports.map((a) => a.iata).join(" ")}`);

describe("where to search a place's flights", () => {
  it("searches a city's airports together, by Travelpayouts' city code", () => {
    expect(codes("agoda-4064")).toEqual(["SIN: SIN XSP"]);
    expect(codes("agoda-8691")).toEqual(["JKT: CGK HLP"]);
    expect(codes("agoda-14524")).toEqual(["KUL: KUL SZB"]);
    expect(codes("agoda-9395")).toEqual(["BKK: DMK BKK"]);
    expect(codes("agoda-14018")[0]).toBe("JOG: YIA JOG");
    expect(codes("agoda-18943")).toEqual(["BDO: BDO KJT"]);
  });

  it("keeps Manila to its own airport, never Clark, and Clark to its own", () => {
    expect(codes("agoda-1622")).toEqual(["MNL: MNL"]);
    expect(codes("agoda-18875")[0]).toBe("CRK: CRK");
    expect(flightEnds([{ iata: "MNL", name: "Manila" }, { iata: "CRK", name: "Clark" }]).map((e) => e.code)).toEqual(["MNL", "CRK"]);
  });

  it("uses an airport's own code when the place may use only one of the city's", () => {
    expect(codes("agoda-19623")).toEqual(["KJT: KJT"]); // Cirebon: Bandung's is over 80 km away
  });

  it("goes on to the next nearest airports within the rules", () => {
    expect(codes("area-port-barton")).toEqual(["SWL: SWL", "PPS: PPS"]); // by hand: 87 km
    expect(codes("area-long-beach-san-vicente")).toEqual(["SWL: SWL", "ENI: ENI"]);
    expect(codes("agoda-711920")).toEqual(["DSY: DSY", "KOS: KOS"]);
    expect(flightEndsFor("nowhere")).toEqual([]);
  });

  it("shows the main airport as the nearest for the cities where it isn't quite", () => {
    const airport = (id: string) => transportFor(id).airport?.iata;
    expect(["agoda-4064", "agoda-8691", "agoda-14524", "agoda-14018"].map(airport)).toEqual(["SIN", "CGK", "KUL", "YIA"]);
    expect(airport("area-port-barton")).toBe("SWL");
  });
});
