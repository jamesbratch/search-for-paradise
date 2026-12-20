import { describe, expect, it } from "vitest";
import { formatOccupancy, formatPrice } from "./format";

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
