import { describe, expect, it } from "vitest";
import { errorIn, errorResponse, STATUS, type SuggestError } from "./errors";

describe("suggestion errors", () => {
  it("reach the browser as the same kind", async () => {
    for (const kind of Object.keys(STATUS) as SuggestError[]) expect(await errorIn(errorResponse(kind))).toBe(kind);
  });

  it("are read from the status when the answer isn't ours", async () => {
    expect(await errorIn(new Response("<html>", { status: 429 }))).toBe("busy");
    expect(await errorIn(new Response("<html>", { status: 503 }))).toBe("failed");
    expect(await errorIn(Response.json({ error: "toString" }, { status: 400 }))).toBe("failed");
    expect(await errorIn(Response.json(null, { status: 500 }))).toBe("failed");
  });
});
