import { expect, it } from "vitest";
import { createMemoryStore } from "../store";
import { createCodeGuard, networkOf, WRONG_CODES_PER_ADDRESS, WRONG_CODES_PER_VISITOR } from "./code-guard";

const DAY = 24 * 60 * 60 * 1000;

it("stops wrong codes for one address, from anywhere, until a day has passed", () => {
  const guard = createCodeGuard(createMemoryStore());
  for (let i = 0; i < WRONG_CODES_PER_ADDRESS; i++) expect(guard.tryCode("ann", `10.0.0.${i}`, 0)).toBe(true);
  expect(guard.tryCode("ann", "10.0.1.1", DAY - 1)).toBe(false);
  expect(guard.tryCode("bob", "10.0.1.1", DAY - 1)).toBe(true);
  expect(guard.tryCode("ann", "10.0.1.1", DAY)).toBe(true);
});

it("stops one visitor's wrong codes for many addresses", () => {
  const guard = createCodeGuard(createMemoryStore());
  for (let i = 0; i < WRONG_CODES_PER_VISITOR; i++) expect(guard.tryCode(`person${i}`, "10.0.0.1", 0)).toBe(true);
  expect(guard.tryCode("ann", "10.0.0.1", 1)).toBe(false);
  // Refused, so not counted against the address either.
  for (let i = 0; i < WRONG_CODES_PER_ADDRESS; i++) expect(guard.tryCode("ann", "10.0.0.2", 1)).toBe(true);
});

it("doesn't count right codes", () => {
  const guard = createCodeGuard(createMemoryStore());
  for (let i = 0; i < 50; i++) {
    expect(guard.tryCode("ann", "10.0.0.1", 0)).toBe(true);
    guard.codeWorked("ann", "10.0.0.1", 0);
  }
});

it("counts one connection's IPv6 addresses together", () => {
  expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
  expect(networkOf("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
  expect(networkOf("2001:DB8::1")).toBe("2001:db8:0:0::/64");
  expect(networkOf("203.0.113.5")).toBe("203.0.113.5");
});
