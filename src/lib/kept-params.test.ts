import { describe, expect, it } from "vitest";
import { keptParams } from "./trip-url";

const ID = "0b9f3c1e-1111-4222-8333-444455556666";
const kept = (text: string) => keptParams(new URLSearchParams(text));

describe("keptParams", () => {
  it("keeps where a trip came from, and nothing else in the link", () => {
    expect(kept(`start=x&saved=${ID}&save=1&copy=1`)).toEqual({ savedId: ID, copy: false, text: `&saved=${ID}` });
    expect(kept("start=x&copy=1")).toEqual({ savedId: null, copy: true, text: "&copy=1" });
    for (const text of ["", "saved=7", "saved=../x", `saved=${ID}x`, "copy=yes"]) {
      expect(kept(text)).toEqual({ savedId: null, copy: false, text: "" });
    }
  });
});
