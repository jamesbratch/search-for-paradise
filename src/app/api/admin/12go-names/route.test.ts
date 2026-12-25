import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nameEntriesSchema } from "@/lib/timetable/name-store";
import { GET } from "./route";

const ask = (query = "", password?: string) =>
  GET(new NextRequest(`http://localhost/api/admin/12go-names${query}`, {
    headers: password === undefined ? {} : { authorization: `Basic ${btoa(`me:${password}`)}` },
  }));

afterEach(() => vi.unstubAllEnvs());

describe("/api/admin/12go-names", () => {
  it("needs the preview password itself, and is shut in production without one", async () => {
    vi.stubEnv("PREVIEW_PASSWORD", "right");
    expect((await ask()).status).toBe(401);
    expect((await ask("", "wrong")).status).toBe(401);
    expect((await ask("", "right")).status).toBe(200);
    vi.stubEnv("PREVIEW_PASSWORD", "");
    vi.stubEnv("NODE_ENV", "production");
    expect((await ask("", "")).status).toBe(401);
  });

  it("gives names as the committed file has them, lookups and progress; never cached", async () => {
    vi.stubEnv("PREVIEW_PASSWORD", "right");
    const names = await ask("", "right");
    expect(names.headers.get("cache-control")).toBe("no-store");
    const text = await names.text();
    const parsed = nameEntriesSchema.parse(JSON.parse(text));
    expect(parsed.every((e) => e.slug && e.source === "runtime")).toBe(true);
    expect(text).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
    expect(await (await ask("?view=progress", "right")).json()).toHaveProperty("travellerPlaces.confirmed");
    expect(Array.isArray(await (await ask("?view=lookups", "right")).json())).toBe(true);
    expect((await ask("?view=other", "right")).status).toBe(400);
  });
});
