import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { SiteFooter } from "@/components/SiteFooter";
import { distanceKm } from "./geo";
import { isHeldBack } from "./held-back";
import { getHotels } from "./hotels";
import { crossesWater } from "./islands";
import { getPlace, placeEntries } from "./place-index";
import { searchPlaces } from "./place-search";
import { choosePlaces } from "./suggest/ideas";
import { tagsOf } from "./suggest/place-tags";
import { MAX_CLOSE_TOGETHER, selectPlaces } from "./suggest/select";
import { airportsWithin, transportFor } from "./transport";

/** Picked by hand on 30 Dec 2026, with the tags and at least the hotels each page lists. */
const PICKED: [id: string, search: string, tags: string[], hotels: number][] = [
  ["agoda-710778", "Pangkalan Bun", ["nature-waterfalls"], 5],
  ["agoda-669494", "Bitung", ["diving-snorkelling"], 10],
  ["area-krui-tanjung-setia", "Krui", ["surf"], 7],
  ["agoda-702158", "San Jose Mindoro", ["diving-snorkelling"], 5],
  ["agoda-12384", "Lampang", ["culture-temples"], 50],
  ["agoda-21253", "Lamphun", ["culture-temples"], 30],
  ["agoda-669514", "Wiang Kaen", ["nature-waterfalls"], 5],
  ["area-koh-ngai", "Koh Ngai", ["diving-snorkelling", "quiet-beaches"], 12],
  ["area-koh-libong", "Koh Libong", ["quiet-beaches", "nature-waterfalls"], 7],
];

describe("the places picked by hand", () => {
  it.each(PICKED)("%s: found as %s, tagged, with hotels near it", async (id, search, tags, count) => {
    const place = getPlace(id)!;
    expect(searchPlaces(search, placeEntries).map((p) => p.id)).toContain(id);
    expect([...tagsOf(id)].toSorted()).toEqual(tags.toSorted());
    expect(isHeldBack(id)).toBe(false);
    const hotels = await getHotels(place);
    expect(hotels.length).toBeGreaterThanOrEqual(count);
  });

  it("have other names people search for", () => {
    const first = (text: string) => searchPlaces(text, placeEntries)[0]?.id;
    expect(first("Tanjung Setia")).toBe("area-krui-tanjung-setia");
    expect(first("Lembeh")).toBe("agoda-669494");
    expect(first("Phu Chi Fa")).toBe("agoda-669514");
    expect(first("Koh Hai")).toBe("area-koh-ngai");
  });

  it("list Tanjung Setia's surf camps with Krui's, though they are 12 km south of the pin", async () => {
    const names = (await getHotels(getPlace("area-krui-tanjung-setia")!)).map((h) => h.name);
    expect(names).toEqual(expect.arrayContaining(["Cabana Surf and Stay", "Krui Ocean"]));
  });

  it("know that the two Trang islands need a boat", () => {
    const [ngai, libong, trang] = ["area-koh-ngai", "area-koh-libong", "agoda-4682"].map((id) => getPlace(id)!);
    expect(crossesWater(trang, ngai) && crossesWater(trang, libong) && crossesWater(ngai, libong)).toBe(true);
  });
});

describe("Cunca Wulang", () => {
  const place = getPlace("agoda-737559")!;

  it("is on Flores, near Labuan Bajo, with no hotel from Sulawesi", async () => {
    expect(distanceKm(place, getPlace("agoda-669526")!)).toBeLessThan(20);
    const hotels = await getHotels(place);
    expect(hotels.length).toBeGreaterThan(0);
    for (const hotel of hotels) expect(distanceKm(place, hotel)).toBeLessThan(20);
    expect(airportsWithin(place.id, 80)[0].iata).toBe("LBJ");
  });
});

describe("the variety rule", () => {
  it("gives at most two ideas within 20 km of each other, when there are enough others", () => {
    for (const id of ["area-ubud", "area-kuta", "phuket", "area-kuta-lombok", "area-panglao", "agoda-9395"]) {
      for (const interests of [[], [["beaches" as const]], [["nightlife" as const]], [["diving-snorkelling" as const]]]) {
        const picked = selectPlaces(placeEntries, [getPlace(id)!], { interests, countryCode: null }, transportFor);
        if (picked.length <= 3) continue;
        picked.forEach((p, i) => {
          const before = picked.slice(0, i).filter((q) => distanceKm(p.place, q.place) < 20);
          expect(before.length, `${id}: ${p.place.name}`).toBeLessThan(MAX_CLOSE_TOGETHER);
        });
      }
    }
  });

  it("still makes up three from places close together when nothing else fits", () => {
    const gilis = placeEntries.filter((e) => ["area-gili-air", "area-gili-meno", "area-gili-trawangan"].includes(e.place.id));
    const picked = choosePlaces(gilis, { anchorIds: ["area-senggigi"], countryCode: null, days: null, month: null, interests: [["beaches"]] }, { transportOf: transportFor, airportsOf: airportsWithin });
    expect(picked).toHaveLength(3);
  });
});

it("every scrolling page links to the credits", () => {
  expect(renderToStaticMarkup(createElement(SiteFooter))).toContain('href="/privacy#credits"');
});

it("every page has the footer", () => {
  const read = (file: string) => readFileSync(file, "utf8");
  const pages = readdirSync("src/app", { recursive: true, encoding: "utf8" }).filter((f) => /(^|\/)(page|not-found)\.tsx$/.test(f));
  expect(pages.length).toBeGreaterThan(9);
  // Those that leave it to their screen.
  const screens: Record<string, string> = { "page.tsx": "PlacePicker", "trip/page.tsx": "ItineraryPanel", "trip/hotels/page.tsx": "HotelsScreen", "suggest/page.tsx": "SuggestScreen" };
  for (const page of pages) expect(read(screens[page] ? `src/components/${screens[page]}.tsx` : `src/app/${page}`), page).toContain("<SiteFooter");
});
