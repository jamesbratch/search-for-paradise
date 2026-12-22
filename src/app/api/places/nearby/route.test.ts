import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import type { Suggestions } from "@/lib/suggest-places";
import { GET } from "./route";

const ask = async (near: string) =>
  (await GET(new NextRequest(`http://localhost/api/places/nearby?near=${near}`)).json()) as Suggestions;

describe("GET /api/places/nearby", () => {
  it("offers places near the chosen ones, with distances", async () => {
    const body = await ask("area-kuta-lombok,area-gili-trawangan");
    expect(body.heading).toBe("Near your places");
    expect(body.places[0]).toMatchObject({ place: { id: "area-gili-meno" }, km: 2 });
  });

  it("ignores unknown ids, and gives the popular places when none are left", async () => {
    const body = await ask("nowhere");
    expect(body.heading).toBe("Popular in Southeast Asia");
    expect(body.places).toHaveLength(8);
  });
});
