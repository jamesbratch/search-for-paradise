import { describe, expect, it } from "vitest";
import overrides from "../src/data/airport-overrides.json";
import placeAirports from "../src/data/place-airports.json";
import otherAirports from "../src/data/other-airports.json";
import { airportsNear, applyOverrides, MAX_AIRPORT_KM, nearestAirport, parseAirports } from "./build-airports.mjs";

// Made-up rows in OurAirports' column layout, at real airport positions.
const CSV = `id,ident,type,name,latitude_deg,longitude_deg,iso_country,scheduled_service,iata_code
1,RPLN,small_airport,El Nido Airport,11.2024,119.4163,PH,yes,ENI
2,RPLL,large_airport,Ninoy Aquino International Airport,14.5086,121.0198,PH,yes,MNL
3,WMKL,medium_airport,Langkawi International Airport,6.3297,99.7287,MY,yes,LGK
4,VTSG,medium_airport,Krabi International Airport,8.0992,98.9862,TH,yes,KBV
5,RPXX,small_airport,No Flights Strip,11.2,119.4,PH,no,NFS
6,RPYY,small_airport,No Code Strip,11.2,119.4,PH,yes,
7,KJFK,large_airport,John F Kennedy International Airport,40.64,-73.78,US,yes,JFK
`;
const airports = parseAirports(CSV);

describe("parseAirports", () => {
  it("keeps Southeast Asian airports with scheduled flights and an IATA code", () => {
    expect(airports.map((a) => a.iata)).toEqual(["ENI", "MNL", "LGK", "KBV"]);
    expect(airports[0]).toEqual({
      iata: "ENI",
      name: "El Nido Airport",
      countryCode: "PH",
      lat: 11.2024,
      lng: 119.4163,
    });
  });
});

describe("nearestAirport", () => {
  it("finds the nearest airport within 80 km, rounded to whole km", () => {
    const elNido = { countryCode: "PH", lat: 11.1956, lng: 119.4075 };
    expect(nearestAirport(elNido, airports)).toEqual({
      iata: "ENI",
      name: "El Nido Airport",
      distanceKm: 1,
    });
  });

  it("returns null when every airport is more than 80 km away", () => {
    // Puerto Princesa: about 210 km from El Nido and far from Manila.
    const puertoPrincesa = { countryCode: "PH", lat: 9.7392, lng: 118.7353 };
    expect(nearestAirport(puertoPrincesa, airports)).toBeNull();
  });

  it("counts an airport at exactly the limit, not one just past it", () => {
    const kmPerDegreeLat = 111.195;
    const at = (km: number) => ({
      countryCode: "PH",
      lat: 14.5086 + km / kmPerDegreeLat,
      lng: 121.0198,
    });
    expect(nearestAirport(at(MAX_AIRPORT_KM - 0.5), airports)?.iata).toBe("MNL");
    expect(nearestAirport(at(MAX_AIRPORT_KM + 0.5), airports)).toBeNull();
  });

  it("ignores airports in another country, however close", () => {
    // Koh Lipe: Langkawi (Malaysia) is about 50 km away, Krabi about 230 km.
    const kohLipe = { countryCode: "TH", lat: 6.4886, lng: 99.3046 };
    expect(nearestAirport(kohLipe, airports)).toBeNull();
  });
});

describe("airportsNear", () => {
  it("lists every airport within 80 km in the country, nearest first", () => {
    const place = { countryCode: "PH", lat: 11, lng: 119 };
    const at = (iata: string, lat: number, countryCode = "PH") => ({ iata, name: iata, countryCode, lat, lng: 119 });
    const list = airportsNear(place, [at("FAR", 11.6), at("OUT", 12), at("NEAR", 11.1), at("ELSE", 11.05, "MY")]);
    expect(list.map((a: { iata: string }) => a.iata)).toEqual(["NEAR", "FAR"]);
    expect(list[0].distanceKm).toBe(11);
  });
});

describe("applyOverrides", () => {
  // Near El Nido, whose own airport is 4 km away.
  const place = { id: "area-near-el-nido", countryCode: "PH", lat: 11.17, lng: 119.39 };
  const nearest = { "area-near-el-nido": nearestAirport(place, airports) };
  const override = (airport: string, placeId = place.id) => [
    { placeId, airport, reason: "test", checkedAt: "2026-12-22" },
  ];

  it("wins over the nearest airport, even beyond 80 km", () => {
    expect(nearest["area-near-el-nido"]?.iata).toBe("ENI");
    const result = applyOverrides({ ...nearest }, [place], airports, override("MNL"));
    expect(result["area-near-el-nido"]).toEqual({
      iata: "MNL",
      name: "Ninoy Aquino International Airport",
      distanceKm: expect.any(Number),
    });
    expect(result["area-near-el-nido"].distanceKm).toBeGreaterThan(MAX_AIRPORT_KM);
  });

  it("refuses a code that is not in the data, or in another country", () => {
    expect(() => applyOverrides({}, [place], airports, override("XXX"))).toThrow(/no airport XXX/);
    expect(() => applyOverrides({}, [place], airports, override("KBV"))).toThrow(/no airport KBV/);
  });

  it("adds a fallback after the nearest airport, which stays the place's own", () => {
    const others: Record<string, { iata: string }[]> = {};
    const result = applyOverrides({ ...nearest }, [place], airports, [{ ...override("MNL")[0], fallbackOnly: true }], others);
    expect(result[place.id].iata).toBe("ENI");
    expect(others[place.id].map((a) => a.iata)).toEqual(["MNL"]);
  });

  it("refuses an unknown place", () => {
    expect(() => applyOverrides({}, [place], airports, override("ENI", "nowhere"))).toThrow(/unknown place/);
  });

  it("is applied in the built file: Moalboal flies from Cebu, Anda from Bohol", () => {
    const built: Record<string, { iata: string }> = placeAirports;
    const others: Record<string, { iata: string }[]> = otherAirports;
    for (const { placeId, airport, ...rest } of overrides) {
      // A fallback comes after the nearest airport, which stays the place's own.
      if ("fallbackOnly" in rest) {
        expect(built[placeId]?.iata, placeId).not.toBe(airport);
        expect(others[placeId].map((a) => a.iata), placeId).toContain(airport);
      } else expect(built[placeId]?.iata, placeId).toBe(airport);
    }
    expect(built["area-moalboal"].iata).toBe("CEB");
    expect(built["area-anda"].iata).toBe("TAG");
  });
});
