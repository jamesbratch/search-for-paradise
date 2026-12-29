import { describe, expect, it } from "vitest";
import { getPlace, placeEntries } from "../place-index";
import type { Place } from "../types";
import { inShortestOrder, MAX_STOP_KM, tooFar } from "./route-order";

const named = (name: string): Place =>
  placeEntries.filter((e) => e.place.name === name).toSorted((a, b) => b.hotelCount - a.hotelCount)[0].place;
const order = (names: string[], startNear = names[0]) =>
  inShortestOrder(names.map((name) => ({ place: named(name) })), named(startNear)).map((s) => s.place.name);
const far = (...names: string[]) => tooFar(names.map(named))?.name;

describe("the shortest order", () => {
  it("undoes the doubling back seen in the AI's routes", () => {
    expect(order(["Hue", "Hoi An", "Phong Nha", "Quy Nhon (Binh Dinh)", "Nha Trang"])).toEqual(["Phong Nha", "Hue", "Hoi An", "Quy Nhon (Binh Dinh)", "Nha Trang"]);
    expect(order(["Puerto Princesa", "El Nido", "Coron", "Long Beach (San Vicente)"])).toEqual(["Puerto Princesa", "Long Beach (San Vicente)", "El Nido", "Coron"]);
  });

  it("goes the way round that starts nearer the place given", () => {
    expect(order(["Phuket", "Koh Phi Phi", "Koh Lanta"])).toEqual(["Phuket", "Koh Phi Phi", "Koh Lanta"]);
    expect(order(["Koh Lanta", "Koh Phi Phi", "Phuket"])).toEqual(["Koh Lanta", "Koh Phi Phi", "Phuket"]);
  });

  it("finishes an island before leaving it", () => {
    const names = order(["Pacifico", "Panglao", "Siargao Island", "Loboc"]);
    expect(Math.abs(names.indexOf("Pacifico") - names.indexOf("Siargao Island"))).toBe(1);
    expect(Math.abs(names.indexOf("Panglao") - names.indexOf("Loboc"))).toBe(1);
  });

  it("keeps every stop once, with what is on it, for one stop to six", () => {
    const stops = ["Hanoi", "Hue", "Hoi An", "Nha Trang", "Dalat", "Vung Tau"].map((name, nights) => ({ place: named(name), nights }));
    for (let n = 1; n <= 6; n++) {
      const given = stops.slice(0, n);
      const result = inShortestOrder(given, given[0].place);
      expect(result.toSorted((a, b) => a.nights - b.nights)).toEqual(given);
    }
  });
});

describe("the distance rule", () => {
  it("is 700 km to the nearest other stop", () => {
    expect(MAX_STOP_KM).toBe(700);
    expect(tooFar(["agoda-17160", "agoda-204060", "agoda-221883", "agoda-115678", "agoda-17161"].map((id) => getPlace(id)!))?.name).toBe("Bình Dương");
  });

  it("allows a flight between two parts of a trip", () => {
    expect(far("Bangkok", "Phuket")).toBeUndefined();
    expect(far("Hue", "Ho Chi Minh City")).toBeUndefined();
    expect(far("Hanoi", "Ninh Bình", "Ho Chi Minh City", "Vung Tau")).toBeUndefined();
  });

  it("doesn't allow one stop at the other end of the country", () => {
    expect(far("Hanoi", "Ninh Bình", "Ho Chi Minh City")).toBe("Ho Chi Minh City");
    expect(far("Chiang Mai", "Chiang Rai", "Phuket")).toBe("Phuket");
  });
});
