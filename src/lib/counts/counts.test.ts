import { readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/count/route";
import TotalsPage from "@/app/totals/page";
import { platform } from "@/lib/platform";
import type { Database } from "../accounts/database";
import type { Session } from "../accounts/service";
import { COUNTED_EVENTS, partnerClick } from "./events";
import { countQuietly, createCounts } from "./service";

vi.mock("@/lib/platform", () => ({ platform: { counts: null, accounts: null, allow: vi.fn() } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3001" }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => null }));
const mocked = platform as unknown as {
  counts: ReturnType<typeof createCounts> | null;
  accounts: { session: () => Promise<Session | null> } | null;
  allow: ReturnType<typeof vi.fn>;
};

const SITE = "http://localhost:3001";
let mf: Miniflare;
let db: Database;
let today = "2027-01-10";
const rows = async () => (await db.prepare("SELECT * FROM daily_counts ORDER BY day, event").all<Record<string, unknown>>()).results;
const send = (body: string, origin = SITE) =>
  POST(new Request(`${SITE}/api/count`, { method: "POST", headers: { origin, "cf-connecting-ip": "203.0.113.5", cookie: "better-auth.session_token=x" }, body }));

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: "export default {}", d1Databases: { DB: "test" }, cf: false }));
  db = (await mf.getD1Database("DB")) as unknown as Database;
  await db.prepare(readFileSync("migrations/0003_daily_counts.sql", "utf8").replace(/^\s*--.*$/gm, "").replace(";", "")).run();
});
afterAll(() => mf.dispose());
beforeEach(async () => {
  await db.prepare("DELETE FROM daily_counts").run();
  today = "2027-01-10";
  mocked.allow.mockReset().mockResolvedValue(true);
  mocked.accounts = null;
  mocked.counts = createCounts({ db, now: () => new Date(`${today}T23:59:00Z`) });
});

describe("POST /api/count", () => {
  it("keeps one number per event and day, and nothing else", async () => {
    expect((await send("click-agoda")).status).toBe(204);
    await Promise.all([send("click-agoda"), send("click-agoda"), send("place-added")]);
    today = "2027-01-11";
    await send("click-agoda");
    expect(await rows()).toEqual([
      { day: "2027-01-10", event: "click-agoda", count: 3 },
      { day: "2027-01-10", event: "place-added", count: 1 },
      { day: "2027-01-11", event: "click-agoda", count: 1 },
    ]);
  });

  it.each(["", "other", "constructor", "trip-saved", "trip-shared", "click-agoda phuket", "x".repeat(5000)])("refuses %s", async (body) => {
    expect((await send(body)).status).toBe(400);
    expect(await rows()).toEqual([]);
  });

  it("counts only from our own pages, within the limit, where there is a database", async () => {
    expect((await send("click-agoda", "https://elsewhere.example")).status).toBe(403);
    mocked.allow.mockResolvedValue(false);
    expect((await send("click-agoda")).status).toBe(429);
    expect(mocked.allow).toHaveBeenCalledWith("count", "203.0.113.5");
    mocked.allow.mockResolvedValue(true);
    mocked.counts = null;
    expect((await send("click-agoda")).status).toBe(404);
    expect(await rows()).toEqual([]);
  });
});

it("never fails what it counts", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await countQuietly({ add: () => Promise.reject(new Error("down")), read: vi.fn() }, "trip-saved");
  await countQuietly(null, "trip-saved");
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});

describe("partnerClick", () => {
  it.each([
    ["https://www.agoda.com/partners/partnersearch.aspx?cid=1&hid=2", undefined, "click-agoda"],
    ["https://12go.asia/en/travel/phuket/koh-lanta?z=1", undefined, "click-12go"],
    ["https://www.klook.com/search/result/?query=Ubud", undefined, "click-klook"],
    ["https://www.aviasales.com/search/MNL0403CEB2", undefined, "click-aviasales"],
    ["https://tp.media/r?x=1", "aviasales", "click-aviasales"],
    ["https://notagoda.com/", undefined, null],
    ["https://agoda.com.evil.example/", undefined, null],
    ["http://localhost:3001/trip?stops=agoda-1:2", undefined, null],
    ["mailto:hello@searchforparadise.com", undefined, null],
    ["https://example.com/", "constructor", null],
  ])("%s", (href, source, event) => expect(partnerClick(href, source)).toBe(event));
});

describe("/totals", () => {
  const signedInAs = (email: string, emailVerified = true) => {
    mocked.accounts = { session: async () => ({ userId: "1", email, emailVerified, signedInAt: 0 }) };
  };

  it("shows every total by day to hello@searchforparadise.com", async () => {
    for (const event of COUNTED_EVENTS) await mocked.counts!.add(event);
    today = "2027-01-12";
    for (let i = 0; i < 4; i++) await mocked.counts!.add("trip-saved");
    signedInAs("hello@searchforparadise.com");
    const html = renderToStaticMarkup(await TotalsPage());
    const table = [...html.matchAll(/<tr.*?<\/tr>/g)].map(([row]) => [...row.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map(([, cell]) => cell));
    expect(table[0]).toEqual(["Day", "Trips created", "Trips saved", "Trips shared", "Places added", "Agoda clicks", "12Go clicks", "Klook clicks", "Aviasales clicks"]);
    expect(table.slice(1)).toEqual([
      ["All time", "1", "5", "1", "1", "1", "1", "1", "1"],
      [expect.stringContaining("12 Jan 2027"), "0", "4", ...Array(6).fill("0")],
      [expect.stringContaining("11 Jan 2027"), ...Array(8).fill("0")],
      [expect.stringContaining("10 Jan 2027"), ...Array(8).fill("1")],
    ]);
  });

  it("is not there for anyone else", async () => {
    const read = vi.spyOn(mocked.counts!, "read");
    await expect(TotalsPage()).rejects.toThrow("not found");
    mocked.accounts = { session: async () => null };
    await expect(TotalsPage()).rejects.toThrow("not found");
    for (const email of ["ann@example.com", "hello@searchforparadise.com.example", "xhello@searchforparadise.com"]) {
      signedInAs(email);
      await expect(TotalsPage()).rejects.toThrow("not found");
    }
    signedInAs("hello@searchforparadise.com", false);
    await expect(TotalsPage()).rejects.toThrow("not found");
    expect(read).not.toHaveBeenCalled();
  });
});
