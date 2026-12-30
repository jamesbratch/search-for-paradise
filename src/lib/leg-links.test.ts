import { expect, it } from "vitest";
import raw from "../data/leg-links.json";
import { type LegLink, legLink } from "./leg-links";
import { TWELVE_GO_AFFILIATE_ID } from "./legs";
import { getPlace } from "./place-index";

/** What is wrong with an entry, or null: the constructor's own link for a route, with our id and no date yet. */
function problem({ from, to, url }: LegLink): string | null {
  if (!getPlace(from) || !getPlace(to) || from === to) return "not two places of ours";
  if (!URL.canParse(url)) return "not a link";
  const { origin, pathname, searchParams, hash } = new URL(url);
  if (origin !== "https://12go.asia" || !/^\/[a-z]{2}\/[a-z-]+\/[^/]+\/[^/]+$/.test(pathname)) return "not a route on 12go.asia";
  if (searchParams.get("z") !== TWELVE_GO_AFFILIATE_ID) return "not our affiliate id";
  return searchParams.has("date") || hash ? "a date or # in it" : null;
}
const LINK = { from: "phuket", to: "koh-phi-phi", url: "https://12go.asia/en/travel/a/b?z=17995494&sub_id=sfp-deeplink" };

it("has only links as 12Go's dashboard makes them, one for each leg", () => {
  const links: LegLink[] = raw;
  expect(links.filter(problem)).toEqual([]);
  expect(new Set(links.map((l) => `${l.from}>${l.to}`)).size).toBe(links.length);
});

it("would catch a wrong one", () => {
  expect(problem(LINK)).toBeNull();
  expect(problem({ ...LINK, to: "nowhere" })).toBe("not two places of ours");
  expect(problem({ ...LINK, url: "https://12go.asia/?z=17995494" })).toBe("not a route on 12go.asia");
  expect(problem({ ...LINK, url: LINK.url.replace("17995494", "1") })).toBe("not our affiliate id");
  expect(problem({ ...LINK, url: `${LINK.url}&date=2027-01-07` })).toBe("a date or # in it");
});

it("adds the leg's day, one way only", () => {
  expect(legLink("phuket", "koh-phi-phi", "2027-02-14", [LINK])).toBe(`${LINK.url}&date=2027-02-14`);
  expect(legLink("koh-phi-phi", "phuket", "2027-02-14", [LINK])).toBeNull();
});
