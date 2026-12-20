import { describe, expect, it } from "vitest";
import { agodaCityIdOf, buildAgodaCityLink, buildAgodaLink } from "./agoda-link";
import { getPlace } from "./place-index";

const search = { cid: "12345", currency: "GBP", adults: 3 } as const;
const stay = { checkIn: "2027-01-20", checkOut: "2027-01-23" };
const PARTNER = "https://www.agoda.com/partners/partnersearch.aspx";

describe("buildAgodaLink", () => {
  it("builds the same link format that Agoda returns", () => {
    expect(buildAgodaLink({ ...search, hotelId: 678, stay })).toBe(
      `${PARTNER}?cid=12345&hid=678&currency=GBP&checkin=2027-01-20&checkout=2027-01-23&NumberofAdults=3&NumberofChildren=0&Rooms=1`,
    );
  });

  it("leaves the dates out when they cannot be booked", () => {
    expect(buildAgodaLink({ ...search, hotelId: 678, stay: null })).toBe(
      `${PARTNER}?cid=12345&hid=678&currency=GBP&NumberofAdults=3&NumberofChildren=0&Rooms=1`,
    );
  });
});

describe("buildAgodaCityLink", () => {
  it("searches a whole city, with the dates and guests", () => {
    expect(buildAgodaCityLink({ ...search, cityId: 717279, stay })).toBe(
      `${PARTNER}?cid=12345&city=717279&currency=GBP&checkin=2027-01-20&checkout=2027-01-23&NumberofAdults=3&NumberofChildren=0&Rooms=1`,
    );
  });

  it("leaves the dates out when they cannot be booked", () => {
    expect(buildAgodaCityLink({ ...search, cityId: 9395, stay: null })).toBe(
      `${PARTNER}?cid=12345&city=9395&currency=GBP&NumberofAdults=3&NumberofChildren=0&Rooms=1`,
    );
  });
});

describe("agodaCityIdOf", () => {
  it.each([
    ["phuket", 16056],
    ["agoda-717279", 717279],
    ["area-ubud", 17193],
  ])("%s searches Agoda city %s", (id, cityId) => {
    expect(agodaCityIdOf(getPlace(id)!)).toBe(cityId);
  });
});
