import { expect, it } from "vitest";
import { buildAgodaLink } from "./agoda-link";

const search = { cid: "12345", hotelId: 678, currency: "GBP", adults: 3 } as const;

it("builds the same link format that Agoda returns", () => {
  const stay = { checkIn: "2027-01-20", checkOut: "2027-01-23" };
  expect(buildAgodaLink({ ...search, stay })).toBe(
    "https://www.agoda.com/partners/partnersearch.aspx?cid=12345&hid=678&currency=GBP&checkin=2027-01-20&checkout=2027-01-23&NumberofAdults=3&NumberofChildren=0&Rooms=1",
  );
});

it("leaves the dates out when they cannot be booked", () => {
  expect(buildAgodaLink({ ...search, stay: null })).toBe(
    "https://www.agoda.com/partners/partnersearch.aspx?cid=12345&hid=678&currency=GBP&NumberofAdults=3&NumberofChildren=0&Rooms=1",
  );
});
