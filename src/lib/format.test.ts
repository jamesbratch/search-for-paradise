import { describe, expect, it } from "vitest";
import { formatDatesShort, formatOccupancy, formatPrice } from "./format";

describe("formatOccupancy", () => {
  it.each([
    [1, "1 room, 1 adult"],
    [3, "1 room, 3 adults"],
  ])("%s adults", (adults, text) => {
    expect(formatOccupancy(adults)).toBe(text);
  });
});

describe("formatPrice", () => {
  it.each([
    [140.67, "USD", "US$140.67"],
    [1576.24, "AUD", "A$1,576.24"],
    [127.38, "GBP", "£127.38"],
  ] as const)("%s %s", (amount, currency, text) => {
    expect(formatPrice(amount, currency)).toBe(text);
  });
});

it("keeps the dates short for a phone's heading", () => {
  expect(formatDatesShort("2027-01-02", "2027-01-30")).toBe("2–30 Jan");
  expect(formatDatesShort("2027-01-28", "2027-02-24")).toBe("28 Jan – 24 Feb");
  expect(formatDatesShort("2027-01-05", "2028-01-09")).toBe("5 Jan – 9 Jan");
});
