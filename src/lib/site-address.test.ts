import { describe, expect, it } from "vitest";
import { siteAddressFor } from "./site-address";

const TRIP = "/trip?start=2027-02-01&stops=area-ubud:4,koh-lanta:5&adults=2";

describe("the site's one address", () => {
  it.each([
    "https://www.searchforparadise.com",
    "http://www.searchforparadise.com",
    "http://searchforparadise.com",
    "https://search-for-paradise.someone.workers.dev",
  ])("%s goes to the same page on the site", (origin) => {
    expect(siteAddressFor(origin + TRIP)).toBe(`https://searchforparadise.com${TRIP}`);
    expect(siteAddressFor(origin)).toBe("https://searchforparadise.com/");
  });

  it.each(["https://searchforparadise.com", "http://localhost:3001", "http://127.0.0.1:8790"])("%s stays", (origin) => {
    expect(siteAddressFor(origin + TRIP)).toBeNull();
  });

  it("never leads off the site, whatever the path", () => {
    for (const path of ["//evil.example/x", "/\\evil.example", "/@evil.example"]) {
      expect(new URL(siteAddressFor(`https://www.searchforparadise.com${path}`)!).host).toBe("searchforparadise.com");
    }
  });
});
