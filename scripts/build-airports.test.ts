import { describe, expect, it } from "vitest";
import { MAX_AIRPORT_KM, nearestAirport, parseAirports } from "./build-airports.mjs";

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
