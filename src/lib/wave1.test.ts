import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CoverageLabel } from "@/components/CoverageLabel";
import { DayTrips } from "@/components/DayTrips";
import { HotelsScreen } from "@/components/HotelsScreen";
import { GET as searchRoute } from "@/app/api/places/route";
import rawAreas from "../data/areas.json";
import rawDayTrips from "../data/day-trips.json";
import { readTrip, savedText } from "./accounts/paths";
import { dayTrips, dayTripsFor, searchDayTrips } from "./day-trips";
import { distanceKm } from "./geo";
import { heldBackIds, isHeldBack } from "./held-back";
import { hiddenTownIds } from "./hidden-towns";
import { getHotels } from "./hotels";
import { crossesWater } from "./islands";
import { getPlace, hotelIdsOf, isKnownPlace, placeEntries } from "./place-index";
import { searchPlaces } from "./place-search";
import { REGIONS } from "./regions";
import { areasSchema, dayTripsSchema } from "./schemas";
import { buildCandidates } from "./suggest/candidates";
import { tagsOf } from "./suggest/place-tags";
import { popularPlaces, suggestPlaces } from "./suggest-places";
import { baseHotelsPath, parseTripParams, serializeTrip } from "./trip-url";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const areas = areasSchema.parse(rawAreas);
const picked = areas.filter((a) => a.hotelIds || a.noHotels);
const without = areas.filter((a) => a.noHotels);
const parse = (text: string) => parseTripParams(new URLSearchParams(text), isKnownPlace);
const HEAD = "start=2027-03-01&end=2027-03-09";
const TAIL = "adults=2&currency=USD";

describe("wave 1's places", () => {
  it("are all known, once, and none is held back or on Samal or Dinagat", () => {
    expect(picked.length).toBeGreaterThan(160);
    expect(new Set(placeEntries.map((e) => e.place.id)).size).toBe(placeEntries.length);
    for (const { id, name } of picked) {
      expect(isKnownPlace(id) && !isHeldBack(id), name).toBe(true);
      expect(name).not.toMatch(/Samal|Dinagat|Hibuson|Balabac|Cuyo/);
    }
  });

  it("list exactly their own hotels, each in one place only", async () => {
    const seen = new Set<number>();
    for (const area of picked) {
      const hotels = (await getHotels(getPlace(area.id)!)).map((h) => h.agodaHotelId);
      expect(hotels.filter((id) => !area.hotelIds?.includes(id)), area.name).toEqual([]);
      // A page lists at most 500.
      expect(hotels.length, area.name).toBe(Math.min(area.hotelIds?.length ?? 0, 500));
      for (const id of area.hotelIds ?? []) {
        expect(seen.has(id), `${area.name} ${id}`).toBe(false);
        seen.add(id);
      }
    }
  });

  it("are tagged as approved", () => {
    expect(tagsOf("area-patong")).toEqual(["beaches", "nightlife"]);
    expect(tagsOf("area-allen-northern-samar")).toEqual(["nature-waterfalls"]);
    expect(tagsOf("agoda-671651")).toEqual(["beaches", "surf", "nature-waterfalls"]); // Baler, now with more than surf
    expect(tagsOf("area-kintamani-mt-batur")).toEqual(["hiking", "nature-waterfalls"]);
  });

  it("know the water around them", () => {
    const between = (a: string, b: string) => crossesWater(getPlace(a)!, getPlace(b)!);
    expect(between("area-koh-larn", "area-jomtien")).toBe(true);
    expect(between("area-weh-island-sabang", "agoda-19806")).toBe(true);
    expect(between("area-lamai", "agoda-17198")).toBe(false);
    expect(between("area-nusa-ceningan", "area-nusa-lembongan")).toBe(false);
  });
});

describe("hidden towns", () => {
  it("can be found and added, but are never suggested", () => {
    expect(hiddenTownIds).toHaveLength(21);
    const candidates = new Set((["PH", "ID", "TH"] as const).flatMap((c) => buildCandidates(c, placeEntries).map((x) => x.id)));
    for (const id of hiddenTownIds) {
      const place = getPlace(id)!;
      expect(searchPlaces(place.name, placeEntries).map((p) => p.id), id).toContain(id);
      expect(parse(`${HEAD}&stops=${id}:8&${TAIL}`), id).not.toBeNull();
      expect(tagsOf(id), id).toEqual([]);
      expect(candidates.has(id), id).toBe(false);
      // Beside it, and beside its neighbours.
      const near = placeEntries.map((e) => e.place).filter((p) => p.id !== id && distanceKm(p, place) < 60).slice(0, 3);
      for (const from of near) expect(suggestPlaces(placeEntries, [from]).places.map((s) => s.place.id), `${id} from ${from.id}`).not.toContain(id);
    }
    expect(popularPlaces(placeEntries).some(({ place }) => hiddenTownIds.includes(place.id))).toBe(false);
  });
});

describe("stops without hotels", () => {
  it("name a base that has some, and are never suggested", async () => {
    expect(without.length).toBeGreaterThan(25);
    const candidates = new Set(buildCandidates("PH", placeEntries).map((x) => x.id));
    for (const { id, noHotels } of without) {
      const base = getPlace(noHotels!.baseId)!;
      expect((await getHotels(base)).length, `${id}: ${base.name}`).toBeGreaterThan(0);
      expect(isHeldBack(base.id), id).toBe(false);
      expect(getPlace(id)).toMatchObject({ noHotels: { base: { id: base.id, name: base.name } } });
      expect(tagsOf(id), id).toEqual([]);
      expect(candidates.has(id), id).toBe(false);
      expect(REGIONS.some((r) => r.optionIds.includes(id)), id).toBe(false);
    }
  });

  it("are marked for camping and homestays where people do stay: the approved ones", () => {
    expect(without.filter((a) => a.noHotels!.camping).map((a) => a.name).toSorted()).toEqual([
      "Alibijaban Island", "Apo Island", "Banton Island", "Calayan Island", "Camiguin de Babuyanes", "Fuga Island", "Hundred Islands",
      "Jomalig Island", "Kalanggaman Island", "Limasawa Island", "Lubang Island", "Sombrero Island (Masbate)",
    ]);
  });

  const screen = (id: string, props: object = {}) => {
    const trip = parse(`${HEAD}&stops=${id}:8&${TAIL}`)!;
    return renderToStaticMarkup(createElement(HotelsScreen, { trip, stopNumber: 1, place: getPlace(id)!, cid: "1", ...props }));
  };

  it("say so on their hotels page, with a link to the base's hotels", () => {
    const html = screen("area-kalanggaman-island");
    expect(html).toContain("No hotels listed here. Nearest base: Palompon");
    expect(html).toContain("camping or in homestays");
    expect(html).toContain("&amp;stop=1&amp;base=agoda-728034");
    expect(html).not.toContain("Agoda");
    expect(screen("area-verde-island")).not.toContain("camping");
  });

  it("aren't labelled as having hotels", () => {
    const label = (id: string) => renderToStaticMarkup(createElement(CoverageLabel, { place: getPlace(id)! }));
    expect(label("area-verde-island")).toContain("Map only");
    expect(label("area-patong")).toContain("Map &amp; hotels");
  });

  it("show whose hotels the base's page has", () => {
    const html = screen("area-kalanggaman-island", { place: getPlace("agoda-728034"), baseFor: "Kalanggaman Island" });
    expect(html).toContain("Hotels in Palompon");
    expect(html).toContain("The nearest base for Kalanggaman Island");
  });
});

describe("day trips", () => {
  it("are each from a known place with hotels, not held back, and none is also a stop", async () => {
    expect(dayTripsSchema.parse(rawDayTrips)).toHaveLength(139);
    expect(new Set(dayTrips.map((d) => d.id)).size).toBe(dayTrips.length);
    const stopNames = new Set(placeEntries.map((e) => e.place.name));
    for (const { name, baseId } of dayTrips) {
      expect((await getHotels(getPlace(baseId)!)).length, name).toBeGreaterThan(0);
      expect(heldBackIds.includes(baseId), name).toBe(false);
      expect(stopNames.has(name), name).toBe(false);
    }
  });

  it("are at most about 55 km from their base", () => {
    const far = dayTrips.filter((d) => d.lat !== undefined && distanceKm({ lat: d.lat!, lng: d.lng! }, getPlace(d.baseId)!) > 56); // Linapacan is 55.5
    expect(far.map((d) => d.name)).toEqual([]);
  });

  it("have no position until it is confirmed", () => {
    expect(dayTrips.filter((d) => d.lat === undefined).map((d) => d.name)).toEqual([
      "Banana Island", "Bulog Dos (Bulog) Island", "Coco Loco Island", "Cowrie Island", "CYC Island", "Luli Island", "Manjuyod Sandbar",
      "Naked Island", "Paguriran Island", "Pandan Island (Honda Bay)", "Shimizu Island", "Snake Island (Honda Bay)",
    ].toSorted((a, b) => dayTrips.findIndex((d) => d.name === a) - dayTrips.findIndex((d) => d.name === b)));
  });

  it("are found by name, each with its base", async () => {
    expect(searchDayTrips("balicasag").map((d) => d.baseId)).toEqual(["area-panglao"]);
    expect(searchDayTrips("Pontod")[0].name).toBe("Virgin Island (Panglao)");
    expect(searchDayTrips("b")).toEqual([]);
    const { dayTrips: found } = await searchRoute({ nextUrl: new URL("http://x/api/places?q=Mount Pulag") } as never).json();
    expect(found).toMatchObject([{ trip: { name: "Mount Pulag" }, base: { name: "Baguio" } }]);
  });

  it("stay in a trip's link only with their base", () => {
    const text = `${HEAD}&stops=area-panglao:5,agoda-102326:3&${TAIL}&days=day-balicasag-island`;
    const trip = parse(text)!;
    expect(trip.dayTripIds).toEqual(["day-balicasag-island"]);
    expect(serializeTrip(trip)).toBe(text);
    // Saved, shared and opened again as it was.
    expect(savedText(text)).toBe(text);
    expect(serializeTrip(readTrip(text)!)).toBe(text);
    expect(serializeTrip({ ...trip, stops: trip.stops.slice(1) })).not.toContain("days=");
    expect(baseHotelsPath(trip, 2, "x")).toContain("&days=day-balicasag-island&stop=2&base=x");
  });

  it("we don't know, or from nowhere in the trip, are left out, and the trip still opens", () => {
    const trip = parse(`${HEAD}&stops=area-panglao:8&${TAIL}&days=day-nowhere,day-mount-pulag,day-balicasag-island,day-balicasag-island,`)!;
    expect(trip.dayTripIds).toEqual(["day-balicasag-island"]);
    expect(parse(`${HEAD}&stops=area-panglao:8&${TAIL}&days=`)).not.toHaveProperty("dayTripIds");
    expect(parse(`${HEAD}&stops=area-panglao:8&${TAIL}`)).not.toHaveProperty("dayTripIds");
  });

  it("say where they are from, that access needs checking, and no journey time", () => {
    const trips = dayTripsFor(["day-balicasag-island", "day-virgin-island-panglao"], ["area-panglao"]);
    const html = renderToStaticMarkup(createElement(DayTrips, { trips, baseName: "Panglao", onRemove: () => {} }));
    expect(html).toContain("Day trip from Panglao");
    expect(html).toContain("Check boats and access before you go.");
    expect(html).toContain('aria-label="Remove Balicasag Island"');
    expect(html).not.toMatch(/\d+ ?(min|hour|km)/);
    expect(renderToStaticMarkup(createElement(DayTrips, { trips: dayTripsFor(["day-luli-island"], ["area-puerto-princesa"]), baseName: "Puerto Princesa" }))).toContain("not on the map");
  });
});

describe("the other areas", () => {
  it("no longer list a hotel that has a place of its own", async () => {
    const canggu = getPlace("area-canggu")!;
    const own = new Set(picked.flatMap((a) => a.hotelIds ?? []));
    expect((await getHotels(canggu)).some((h) => own.has(h.agodaHotelId))).toBe(false);
    expect(hotelIdsOf("area-canggu")).toBeUndefined();
  });
});
