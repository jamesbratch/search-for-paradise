// Every accounts flow, through the route handlers, on a real local D1 database.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as googleCallback from "@/app/api/auth/callback/google/route";
import * as codeRoute from "@/app/api/account/code/route";
import * as confirmRoute from "@/app/api/account/confirm/route";
import * as googleRoute from "@/app/api/account/google/route";
import * as linkRoute from "@/app/api/account/link/route";
import * as accountRoute from "@/app/api/account/route";
import * as signOutRoute from "@/app/api/account/sign-out/route";
import * as tripRoute from "@/app/api/trips/[id]/route";
import * as shareRoute from "@/app/api/trips/[id]/share/route";
import * as tripsRoute from "@/app/api/trips/route";
import SharedTripPage from "@/app/shared/[token]/page";
import { platform } from "@/lib/platform";
import { createMemoryStore } from "../store";
import { createCodeGuard, WRONG_CODES_PER_ADDRESS, WRONG_CODES_PER_VISITOR } from "./code-guard";
import type { Database } from "./database";
import { CODE_TRIES } from "./limits";
import { safeNext } from "./paths";
import { saveStateFor } from "./save-state";
import { type Accounts, createAccounts } from "./service";
import { deleteExpired, MAX_SAVED_TRIPS } from "./trips";

vi.mock("@/lib/platform", () => ({ platform: { accounts: null, allow: vi.fn() } }));
let pageCookie = "";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3001", cookie: pageCookie }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  notFound: () => {
    throw new Error("not found");
  },
}));
const mocked = platform as unknown as { accounts: Accounts | null; allow: ReturnType<typeof vi.fn>; counts?: { add: (event: string) => Promise<void> } };

const SITE = "http://localhost:3001";
const TRIP = "start=2027-03-01&end=2027-03-11&stops=phuket:4,koh-lanta:6&adults=2&currency=USD";
const OTHER_TRIP = TRIP.replace("koh-lanta:6", "koh-lipe:6");

let mf: Miniflare;
let db: Database;
let links: { email: string; url: URL; code: string }[] = [];
let allowAddress = vi.fn<(key: string) => Promise<boolean>>();

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: "export default {}", d1Databases: { DB: "test" }, cf: false }));
  db = (await mf.getD1Database("DB")) as unknown as Database;
  const sql = readFileSync("migrations/0001_accounts.sql", "utf8").replace(/^\s*--.*$/gm, "");
  await db.batch(sql.split(";").filter((s) => s.trim()).map((s) => db.prepare(s)));
});
afterAll(() => mf.dispose());

beforeEach(async () => {
  await db.batch(["share_links", "trips", '"session"', '"account"', '"verification"', '"user"'].map((t) => db.prepare(`DELETE FROM ${t}`)));
  links = [];
  pageCookie = "";
  allowAddress = vi.fn<(key: string) => Promise<boolean>>().mockResolvedValue(true);
  mocked.allow = vi.fn(async () => true);
  const guard = createCodeGuard(createMemoryStore());
  mocked.accounts = createAccounts({
    db,
    secret: "a-test-secret-kX92mQpL7vR4tZ8wB3nY6cD1",
    google: { clientId: "client", clientSecret: "client-secret" },
    deliver: async (email, url, code) => void links.push({ email, url: new URL(url), code }),
    allowAddress: (key) => allowAddress(key),
    codes: { tryCode: async (key, visitor) => guard.tryCode(key, visitor), codeWorked: async (key, visitor) => guard.codeWorked(key, visitor) },
  });
  vi.unstubAllGlobals();
});

type Options = { cookie?: string; body?: unknown; form?: Record<string, string>; headers?: Record<string, string> };
function request(method: string, path: string, { cookie, body, form, headers }: Options = {}) {
  return new Request(SITE + path, {
    method,
    headers: { origin: SITE, "user-agent": "Test Browser", "cf-connecting-ip": "203.0.113.5", ...(cookie && { cookie }), ...headers },
    body: form ? new URLSearchParams(form) : body === undefined ? undefined : JSON.stringify(body),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
/** The cookies a browser would now send. */
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((c) => !/max-age=0/i.test(c))
    .map((c) => c.split(";")[0])
    .join("; ");
const rows = async (table: string) => (await db.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>()).results;

const askLink = (email: string, next?: string) => linkRoute.POST(request("POST", "/api/account/link", { body: { email, next } }));
const press = (url: URL, headers?: Record<string, string>) =>
  confirmRoute.POST(request("POST", "/api/account/confirm", { form: Object.fromEntries(url.searchParams), headers }));
const typeCode = (email: string, code: string, { next, ip = "203.0.113.5", ...headers }: Record<string, string> = {}) =>
  codeRoute.POST(request("POST", "/api/account/code", { body: { email, code, next }, headers: { "cf-connecting-ip": ip, ...headers } }));
/** Six digits that are not the code. */
const wrong = (code: string, by = 1) => String((Number(code) + by) % 1_000_000).padStart(6, "0");
async function signIn(email: string) {
  await askLink(email);
  return cookiesOf(await press(links.at(-1)!.url));
}
async function save(cookie: string | undefined, trip: string) {
  return tripsRoute.POST(request("POST", "/api/trips", { cookie, body: { trip } }));
}
const savedId = async (cookie: string, trip = TRIP) => ((await (await save(cookie, trip)).json()) as { id: string }).id;
const userId = async (email: string) => (await db.prepare('SELECT id FROM "user" WHERE email = ?').bind(email).first<{ id: string }>())!.id;

describe("daily totals", () => {
  const add = vi.fn<(event: string) => Promise<void>>();
  beforeEach(() => {
    add.mockReset().mockResolvedValue(undefined);
    mocked.counts = { add };
  });
  afterEach(() => delete mocked.counts);
  const share = (cookie: string, id: string) => shareRoute.POST(request("POST", `/api/trips/${id}/share`, { cookie }), params(id));

  it("count each new saved trip and share link once, by name only", async () => {
    const cookie = await signIn("ann@example.com");
    const id = await savedId(cookie);
    await savedId(cookie);
    expect(add.mock.calls).toEqual([["trip-saved"]]);
    await share(cookie, id);
    await share(cookie, id);
    expect(add.mock.calls).toEqual([["trip-saved"], ["trip-shared"]]);
    expect((await save(undefined, TRIP)).status).toBe(401);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it("never stop a trip being saved or shared", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    add.mockRejectedValue(new Error("down"));
    const cookie = await signIn("ann@example.com");
    const id = await savedId(cookie);
    expect(((await (await share(cookie, id)).json()) as { token: string }).token).toMatch(/^[\w-]{43}$/);
    log.mockRestore();
  });
});

describe("sign-in links", () => {
  it("signs in once, and goes back to the trip to save", async () => {
    const next = `/trip?${TRIP}&save=1`;
    expect((await askLink("Ann@Example.com", next)).status).toBe(200);
    const { email, url } = links[0];
    expect([email, url.origin, url.pathname, url.searchParams.get("next")]).toEqual(["ann@example.com", SITE, "/sign-in/confirm", next]);
    expect(await rows('"user"')).toEqual([]); // nothing until the button

    const first = await press(url);
    expect([first.status, first.headers.get("location")]).toEqual([303, SITE + next]);
    expect(first.headers.get("set-cookie")).toMatch(/session_token=.*HttpOnly.*SameSite=Lax/i);
    expect((await save(cookiesOf(first), TRIP)).status).toBe(200);

    const second = await press(url);
    expect(second.headers.get("location")).toContain("/sign-in?next=");
    expect(second.headers.get("location")).toContain("error=INVALID_TOKEN");
    expect(cookiesOf(second)).toBe("");
  });

  it("works for one of two presses at the same moment", async () => {
    await askLink("ann@example.com");
    const answers = await Promise.all([press(links[0].url), press(links[0].url)]);
    expect(answers.filter((r) => cookiesOf(r) !== "")).toHaveLength(1);
  });

  it("keeps only a hash of the token, and an expired one signs nobody in", async () => {
    await askLink("ann@example.com");
    const token = links[0].url.searchParams.get("token")!;
    const stored = (await rows('"verification"')).find((row) => String(row.identifier).startsWith("magic-link:"))!;
    expect(JSON.stringify(stored)).not.toContain(token);
    const minutes = (Date.parse(String(stored.expiresAt)) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);

    await db.prepare('UPDATE "verification" SET "expiresAt" = ?').bind(new Date(Date.now() - 1000).toISOString()).run();
    expect((await press(links[0].url)).headers.get("location")).toContain("INVALID_TOKEN");
    expect(await rows('"session"')).toEqual([]);
  });

  it("keeps the email address and nothing else about the person", async () => {
    await signIn("ann@example.com");
    expect(await rows('"user"')).toMatchObject([{ email: "ann@example.com", name: "", image: null }]);
    expect(await rows('"session"')).toMatchObject([{ ipAddress: null, userAgent: null }]);
  });

  it("is limited per visitor and per address, with a hash of the address", async () => {
    mocked.allow.mockResolvedValueOnce(false);
    expect((await askLink("ann@example.com")).status).toBe(429);
    expect(mocked.allow).toHaveBeenCalledWith("signin", "203.0.113.5");

    allowAddress.mockResolvedValue(false);
    expect((await askLink("ann@example.com")).status).toBe(429);
    await askLink("ANN@example.com");
    const keys = allowAddress.mock.calls.map(([key]) => key);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).not.toContain("ann");
    expect(links).toEqual([]);
  });

  it("answers the same for known and unknown addresses", async () => {
    await signIn("ann@example.com");
    const known = await askLink("ann@example.com");
    const unknown = await askLink("bob@example.com");
    expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
  });

  it("refuses bad addresses and presses from other sites", async () => {
    expect((await askLink("not an address")).status).toBe(400);
    await askLink("ann@example.com");
    for (const origin of ["https://evil.example", "null", ""]) expect((await press(links[0].url, { origin })).status).toBe(403);
    expect(cookiesOf(await press(links[0].url))).not.toBe("");
  });
});

describe("sign-in codes", () => {
  it("signs in once, whatever the spaces and capitals, without showing scripts the session", async () => {
    const next = `/trip?${TRIP}&save=1`;
    await askLink("Ann@Example.com", next);
    const { code } = links[0];
    expect(code).toMatch(/^\d{6}$/);
    const first = await typeCode("ANN@example.com", ` ${code.slice(0, 3)} ${code.slice(3)} `, { next });
    expect([first.status, await first.json()]).toEqual([200, { next }]);
    expect(first.headers.get("set-cookie")).toMatch(/session_token=.*HttpOnly.*SameSite=Lax/i);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect((await save(cookiesOf(first), TRIP)).status).toBe(200);
    expect(await rows('"user"')).toMatchObject([{ email: "ann@example.com", name: "", image: null }]);
    expect(await rows('"session"')).toMatchObject([{ ipAddress: null, userAgent: null }]);

    const second = await typeCode("ann@example.com", code);
    expect([second.status, await second.json(), cookiesOf(second)]).toEqual([400, { error: "wrong-code" }, ""]);
  });

  it("uses up the link with the code, and the code with the link, for that address only", async () => {
    await askLink("bob@example.com");
    await askLink("ann@example.com");
    expect((await typeCode("ann@example.com", links[1].code)).status).toBe(200);
    expect((await press(links[1].url)).headers.get("location")).toContain("INVALID_TOKEN");

    await askLink("ann@example.com");
    expect(cookiesOf(await press(links[2].url))).not.toBe("");
    expect((await typeCode("ann@example.com", links[2].code)).status).toBe(400);
    expect((await typeCode("bob@example.com", links[0].code)).status).toBe(200);
  });

  it("is the same account as the link", async () => {
    await signIn("ann@example.com");
    await askLink("ann@example.com");
    await typeCode("ann@example.com", links.at(-1)!.code);
    expect(await rows('"user"')).toHaveLength(1);
  });

  it("works for one of two tries at the same moment", async () => {
    await askLink("ann@example.com");
    const answers = await Promise.all([1, 2].map(() => typeCode("ann@example.com", links[0].code)));
    expect(answers.filter((r) => cookiesOf(r) !== "")).toHaveLength(1);
  });

  it("keeps no code that six digits' worth of guesses would undo, and lasts 10 minutes", async () => {
    await askLink("ann@example.com");
    const stored = (await rows('"verification"')).find((row) => row.identifier === "sign-in-otp-ann@example.com")!;
    const { code } = links[0];
    expect(stored.value).not.toContain(code);
    expect(stored.value).not.toContain(createHash("sha256").update(code).digest("base64url"));
    const minutes = (Date.parse(String(stored.expiresAt)) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);

    await db.prepare('UPDATE "verification" SET "expiresAt" = ?').bind(new Date(Date.now() - 1000).toISOString()).run();
    const late = await typeCode("ann@example.com", code);
    expect([late.status, await late.json()]).toEqual([400, { error: "wrong-code" }]);
    expect(await rows('"session"')).toEqual([]);
  });

  it("is the newest one only, for the address it was sent to", async () => {
    await askLink("ann@example.com");
    await askLink("ann@example.com");
    await askLink("bob@example.com");
    const [old, latest, bobs] = links.map((l) => l.code);
    if (old !== latest) expect((await typeCode("ann@example.com", old)).status).toBe(400);
    if (bobs !== latest) expect((await typeCode("ann@example.com", bobs)).status).toBe(400);
    expect((await typeCode("ann@example.com", latest)).status).toBe(200);
  });

  it("answers the same for a wrong code and for an address that never asked", async () => {
    await askLink("ann@example.com");
    const known = await typeCode("ann@example.com", wrong(links[0].code));
    const unknown = await typeCode("bob@example.com", "123456");
    expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
    expect(await rows('"user"')).toEqual([]);
  });

  it("stops after too many wrong tries, even for the right code; the link still works", async () => {
    await askLink("ann@example.com");
    const { code, url } = links[0];
    for (let i = 1; i <= CODE_TRIES; i++) expect((await typeCode("ann@example.com", wrong(code, i))).status).toBe(400);
    expect((await typeCode("ann@example.com", code)).status).toBe(400);
    expect(cookiesOf(await press(url))).not.toBe("");
  });

  it("limits wrong codes for an address across new emails and visitors", async () => {
    for (let i = 0; i < WRONG_CODES_PER_ADDRESS; i++) {
      if (i % CODE_TRIES === 0) await askLink("ann@example.com");
      expect((await typeCode("ann@example.com", wrong(links.at(-1)!.code), { ip: `198.51.100.${i}` })).status).toBe(400);
    }
    await askLink("ann@example.com");
    const { code, url } = links.at(-1)!;
    const refused = await typeCode("ann@example.com", code, { ip: "198.51.100.200" });
    expect([refused.status, await refused.json(), cookiesOf(refused)]).toEqual([429, { error: "too-many-codes" }, ""]);
    expect(cookiesOf(await press(url))).not.toBe("");
  });

  it("limits one visitor's wrong codes across addresses, and nobody else's", async () => {
    for (let i = 0; i < WRONG_CODES_PER_VISITOR; i++) expect((await typeCode(`person${i}@example.com`, "123456")).status).toBe(400);
    await askLink("ann@example.com");
    expect((await typeCode("ann@example.com", links[0].code)).status).toBe(429);
    expect((await typeCode("ann@example.com", links[0].code, { ip: "198.51.100.1" })).status).toBe(200);
  });

  it("refuses what isn't a code, other sites and too many requests, without using a try", async () => {
    await askLink("ann@example.com");
    const { code } = links[0];
    for (const bad of ["", "12345", "1234567", "abcdef"]) expect((await typeCode("ann@example.com", bad)).status).toBe(400);
    expect((await typeCode("ann@example.com", code, { origin: "https://evil.example" })).status).toBe(403);
    mocked.allow.mockResolvedValueOnce(false);
    expect((await typeCode("ann@example.com", code)).status).toBe(429);
    expect((await typeCode("ann@example.com", code)).status).toBe(200);
  });
});

describe("where sign-in leads", () => {
  it("is My trips or a valid trip, never anywhere else", () => {
    expect(safeNext(`/trip?${TRIP}&save=1&x=y`)).toBe(`/trip?${TRIP}&save=1`);
    expect(safeNext(`/trip?${TRIP}`)).toBe(`/trip?${TRIP}`);
    const id = "0b9f3c1e-1111-4222-8333-444455556666";
    expect(safeNext(`/trip?${TRIP}&saved=${id}`)).toBe(`/trip?${TRIP}&saved=${id}`);
    expect(safeNext(`/trip?${TRIP}&saved=%26x`)).toBe(`/trip?${TRIP}`);
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/trip?stops=x", "/api/account", undefined, ["/trip"]]) {
      expect(safeNext(next)).toBe("/trips");
    }
  });
});

describe("Google", () => {
  const idToken = (claims: object) =>
    [{ alg: "RS256" }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".sig";

  /** Google's side: its page, then its answer to the code. */
  async function viaGoogle(claims: object, cookie = "") {
    const start = await googleRoute.POST(request("POST", "/api/account/google", { cookie, body: { next: `/trip?${TRIP}&save=1` } }));
    const { url } = (await start.json()) as { url: string };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input instanceof Request ? input.url : input)).toBe("https://oauth2.googleapis.com/token");
      return Response.json({ access_token: "google-access", refresh_token: "google-refresh", expires_in: 3600, token_type: "Bearer", id_token: idToken(claims) });
    }));
    const google = new URL(url);
    const back = `/api/auth/callback/google?${new URLSearchParams({ code: "code", state: google.searchParams.get("state")! })}`;
    const finish = (cookies = cookiesOf(start)) => googleCallback.GET(request("GET", back, { cookie: cookies }));
    return { google, finish };
  }
  const ANN = { iss: "https://accounts.google.com", aud: "client", sub: "g-1", email: "ann@example.com", email_verified: true, name: "Ann Smith", picture: "https://lh3.example/ann.jpg", exp: 4e9, iat: 1 };

  it("asks for the address only, signs in, and keeps no name, picture or tokens", async () => {
    const { google, finish } = await viaGoogle(ANN);
    expect([google.origin, google.searchParams.get("scope")?.split(" ").sort()]).toEqual(["https://accounts.google.com", ["email", "openid"]]);
    expect(google.searchParams.get("redirect_uri")).toBe(`${SITE}/api/auth/callback/google`);

    const done = await finish();
    expect(done.headers.get("location")).toContain(`/trip?${TRIP}&save=1`);
    expect((await save(cookiesOf(done), TRIP)).status).toBe(200);

    const everything = JSON.stringify([await rows('"user"'), await rows('"account"'), await rows('"session"'), await rows('"verification"')]);
    expect(everything).toContain("ann@example.com");
    for (const secret of ["Ann Smith", "lh3.example", "google-access", "google-refresh", ".sig", "Test Browser", "203.0.113.5"]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("is the same account as a sign-in link to that address", async () => {
    await signIn("ann@example.com");
    const done = await (await viaGoogle(ANN)).finish();
    expect(done.headers.get("location")).not.toContain("error=");
    expect(await rows('"user"')).toHaveLength(1);
    // And again, now that Google is known: still nothing kept.
    await (await viaGoogle(ANN)).finish();
    expect(await rows('"account"')).toMatchObject([{ accessToken: null, refreshToken: null, idToken: null }]);
    expect(await rows('"user"')).toMatchObject([{ name: "", image: null }]);
  });

  it("refuses an answer in a browser that didn't ask", async () => {
    const done = await (await viaGoogle(ANN)).finish("");
    expect(done.headers.get("location")).toContain("error=");
    expect(await rows('"user"')).toEqual([]);
  });
});

describe("saved trips", () => {
  it("need a sign-in", async () => {
    expect((await save(undefined, TRIP)).status).toBe(401);
    expect((await save("better-auth.session_token=made.up", TRIP)).status).toBe(401);
  });

  it("keep a trip once, named after its places, and refuse what isn't one", async () => {
    const cookie = await signIn("ann@example.com");
    const id = await savedId(cookie);
    expect(await savedId(cookie)).toBe(id);
    expect(await rows("trips")).toMatchObject([{ id, title: "Phuket, Koh Lanta", trip_url: TRIP }]);
    for (const trip of ["", "stops=nowhere:3", TRIP.replace("phuket", "made-up"), `${TRIP}&x=${"y".repeat(5000)}`, 7]) {
      expect((await save(cookie, trip as string)).status, String(trip).slice(0, 40)).toBe(400);
    }
    // Only the trip itself is kept, not what else the link held.
    expect(await savedId(cookie, `${TRIP}&note=secret`)).toBe(id);
  });

  it("are renamed and deleted by their owner only", async () => {
    const ann = await signIn("ann@example.com");
    const bob = await signIn("bob@example.com");
    const id = await savedId(ann);
    const rename = (cookie: string, title: string) =>
      tripRoute.PATCH(request("PATCH", `/api/trips/${id}`, { cookie, body: { title } }), params(id));
    const remove = (cookie: string) => tripRoute.DELETE(request("DELETE", `/api/trips/${id}`, { cookie }), params(id));
    const share = (cookie: string) => shareRoute.POST(request("POST", `/api/trips/${id}/share`, { cookie }), params(id));

    expect((await rename(ann, "  Honeymoon ")).status).toBe(200);
    expect((await rename(ann, " ")).status).toBe(400);
    expect((await rename(ann, "x".repeat(101))).status).toBe(400);
    expect((await rename(bob, "Mine")).status).toBe(404);
    expect((await share(bob)).status).toBe(404);
    await share(ann);
    await remove(bob);
    expect(await rows("trips")).toMatchObject([{ title: "Honeymoon" }]);
    expect((await remove(ann)).status).toBe(204);
    expect([await rows("trips"), await rows("share_links")]).toEqual([[], []]);
  });

  it("stop at the limit", async () => {
    const cookie = await signIn("ann@example.com");
    const { trips } = mocked.accounts!;
    const id = await userId("ann@example.com");
    for (let i = 0; i < MAX_SAVED_TRIPS; i++) await trips.save(id, "Trip", `n=${i}`);
    expect((await save(cookie, TRIP)).status).toBe(409);
    expect(await trips.list(id)).toHaveLength(MAX_SAVED_TRIPS);
  });

  it("refuse requests from other sites, and too many", async () => {
    const cookie = await signIn("ann@example.com");
    const evil = request("POST", "/api/trips", { cookie, body: { trip: TRIP }, headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } });
    expect((await tripsRoute.POST(evil)).status).toBe(403);
    mocked.allow.mockResolvedValueOnce(false);
    expect((await save(cookie, TRIP)).status).toBe(429);
    expect(await rows("trips")).toEqual([]);
  });
});

describe("editing a saved trip", () => {
  const change = (cookie: string | undefined, id: string, trip: string) =>
    tripRoute.PATCH(request("PATCH", `/api/trips/${id}`, { cookie, body: { trip } }), params(id));

  it("updates that trip, its date and a name nobody chose", async () => {
    const cookie = await signIn("ann@example.com");
    const id = await savedId(cookie);
    await db.prepare("UPDATE trips SET created = ?, updated = ?").bind("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z").run();
    expect((await change(cookie, id, OTHER_TRIP)).status).toBe(200);
    const [trip, ...others] = await rows("trips");
    expect(others).toEqual([]);
    expect(trip).toMatchObject({ id, trip_url: OTHER_TRIP, title: "Phuket, Koh Lipe", created: "2026-01-01T00:00:00.000Z" });
    expect(Date.now() - Date.parse(String(trip.updated))).toBeLessThan(60_000);

    await tripRoute.PATCH(request("PATCH", `/api/trips/${id}`, { cookie, body: { title: "Honeymoon" } }), params(id));
    await change(cookie, id, TRIP);
    expect(await rows("trips")).toMatchObject([{ title: "Honeymoon", trip_url: TRIP }]);
  });

  it("as a new trip leaves the first as it was", async () => {
    const cookie = await signIn("ann@example.com");
    const id = await savedId(cookie);
    expect(await savedId(cookie, OTHER_TRIP)).not.toBe(id);
    expect((await rows("trips")).map((t) => t.trip_url).sort()).toEqual([TRIP, OTHER_TRIP].sort());
    // Changed into the other one, it would be a second copy.
    const same = await change(cookie, id, OTHER_TRIP);
    expect([same.status, await same.json()]).toEqual([409, { error: "same" }]);
    expect(await rows("trips")).toHaveLength(2);
  });

  it("is for its owner, signed in, with a valid trip", async () => {
    const ann = await signIn("ann@example.com");
    const bob = await signIn("bob@example.com");
    const id = await savedId(ann);
    expect((await change(bob, id, OTHER_TRIP)).status).toBe(404);
    expect((await change(undefined, id, OTHER_TRIP)).status).toBe(401);
    expect((await change(ann, id, "stops=nowhere:3")).status).toBe(400);
    expect(await rows("trips")).toMatchObject([{ trip_url: TRIP }]);
  });
});

describe("the save buttons on the trip page", () => {
  const state = (extra: string, cookie = "") => {
    pageCookie = cookie;
    return saveStateFor(new URLSearchParams(TRIP + extra));
  };

  it("know a trip opened from My trips, by its owner only", async () => {
    const ann = await signIn("ann@example.com");
    const bob = await signIn("bob@example.com");
    const id = await savedId(ann);
    expect(await state(`&saved=${id}`, ann)).toEqual({ saved: { id, trip: TRIP }, copy: false });
    const fresh = { saved: null, copy: false };
    expect(await state(`&saved=${id}`, bob)).toEqual(fresh);
    expect(await state(`&saved=${id}`)).toEqual(fresh);
    expect(await state("", ann)).toEqual(fresh);
  });

  it("say it is a copy when someone signed in comes from a share link", async () => {
    const bob = await signIn("bob@example.com");
    expect(await state("&copy=1", bob)).toEqual({ saved: null, copy: true });
    expect(await state("&copy=1")).toEqual({ saved: null, copy: false });
  });

  it("aren't there without accounts, and need no session check for most trips", async () => {
    const check = vi.spyOn(mocked.accounts!, "session");
    await state("");
    expect(check).not.toHaveBeenCalled();
    mocked.accounts = null;
    expect(await state("")).toBeNull();
  });
});

describe("the shared page", () => {
  it("offers a copy to someone else signed in, the trip itself to its owner, and the planner to a guest", async () => {
    const ann = await signIn("ann@example.com");
    const bob = await signIn("bob@example.com");
    const id = await savedId(ann);
    const { token } = (await (await shareRoute.POST(request("POST", `/api/trips/${id}/share`, { cookie: ann }), params(id))).json()) as { token: string };
    const page = async (cookie: string) => {
      pageCookie = cookie;
      const html = renderToStaticMarkup(await SharedTripPage({ params: Promise.resolve({ token }), searchParams: Promise.resolve({}) }));
      expect(html).toContain("Koh Lanta");
      expect(html).not.toContain("example.com");
      return html;
    };
    const guest = await page("");
    expect(guest).toContain("Open a copy in the planner");
    expect(guest).toContain("copy=1");
    expect(guest).not.toContain("Save a copy");

    const other = await page(bob);
    expect(other).toContain("Save a copy");
    // The owner's trip id is for the owner.
    expect(guest + other).not.toContain(id);

    const own = await page(ann);
    expect(own).toContain(`saved=${id}`);
    expect(own).not.toContain("Save a copy");
  });
});

describe("share links", () => {
  it("show the trip and nothing about its owner, until stopped", async () => {
    const cookie = await signIn("ann@example.com");
    const id = await savedId(cookie);
    const share = async () =>
      ((await (await shareRoute.POST(request("POST", `/api/trips/${id}/share`, { cookie }), params(id))).json()) as { token: string }).token;
    const { trips } = mocked.accounts!;

    const token = await share();
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(await share()).toBe(token);
    expect(await trips.shared(token)).toEqual({ title: "Phuket, Koh Lanta", tripUrl: TRIP });
    expect(await trips.shared("x")).toBeNull();

    await shareRoute.DELETE(request("DELETE", `/api/trips/${id}/share`, { cookie }), params(id));
    expect(await trips.shared(token)).toBeNull();
    expect((await trips.list(await userId("ann@example.com")))[0].shareToken).toBeNull();
    const next = await share();
    expect(next).not.toBe(token);

    await db.prepare("UPDATE share_links SET expires = ? WHERE token = ?").bind("2020-01-01T00:00:00.000Z", next).run();
    expect(await trips.shared(next)).toBeNull();
  });
});

describe("signing out and deleting", () => {
  const remove = (cookie: string) => accountRoute.DELETE(request("DELETE", "/api/account", { cookie }));

  it("signs out at once, for a copied cookie too", async () => {
    const cookie = await signIn("ann@example.com");
    expect((await signOutRoute.POST(request("POST", "/api/account/sign-out", { cookie }))).status).toBe(200);
    expect((await save(cookie, TRIP)).status).toBe(401);
  });

  it("deletes everything about that person and nobody else", async () => {
    const ann = await signIn("ann@example.com");
    const bob = await signIn("bob@example.com");
    const id = await savedId(ann);
    await savedId(bob, OTHER_TRIP);
    await shareRoute.POST(request("POST", `/api/trips/${id}/share`, { cookie: ann }), params(id));
    await askLink("ann@example.com");

    const done = await remove(ann);
    expect(done.status).toBe(204);
    expect(done.headers.get("set-cookie")).toMatch(/session_token=;.*Max-Age=0/i);
    const tables = ['"user"', '"session"', '"account"', '"verification"', "trips", "share_links"];
    const left = JSON.stringify(await Promise.all(tables.map(rows)));
    expect(left).not.toContain("ann@example.com");
    expect((await Promise.all(tables.map(rows))).map((r) => r.length)).toEqual([1, 1, 0, 0, 1, 0]);
    expect((await save(ann, TRIP)).status).toBe(401);
    expect((await press(links.at(-1)!.url)).headers.get("location")).toContain("INVALID_TOKEN");
  });

  it("needs a recent sign-in", async () => {
    const cookie = await signIn("ann@example.com");
    await db.prepare('UPDATE "session" SET "createdAt" = ?').bind(new Date(Date.now() - 16 * 60_000).toISOString()).run();
    const refused = await remove(cookie);
    expect([refused.status, await refused.json()]).toEqual([403, { error: "sign-in-again" }]);
    expect(await rows('"user"')).toHaveLength(1);
    expect((await remove(await signIn("ann@example.com"))).status).toBe(204);
  });

  it("clears out what has expired", async () => {
    await signIn("ann@example.com");
    await askLink("ann@example.com");
    await deleteExpired(db);
    expect([(await rows('"session"')).length, (await rows('"verification"')).length]).toEqual([1, 2]);
    await deleteExpired(db, new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString());
    expect([(await rows('"session"')).length, (await rows('"verification"')).length]).toEqual([0, 0]);
  });
});

it("without accounts every route answers 404", async () => {
  mocked.accounts = null;
  const id = params("x");
  const answers = await Promise.all([
    askLink("ann@example.com"),
    googleRoute.POST(request("POST", "/api/account/google", { body: {} })),
    googleCallback.GET(request("GET", "/api/auth/callback/google?code=x&state=y")),
    confirmRoute.POST(request("POST", "/api/account/confirm", { form: { token: "x" } })),
    signOutRoute.POST(request("POST", "/api/account/sign-out")),
    accountRoute.DELETE(request("DELETE", "/api/account")),
    save("x", TRIP),
    tripRoute.PATCH(request("PATCH", "/api/trips/x", { body: { title: "x" } }), id),
    tripRoute.DELETE(request("DELETE", "/api/trips/x"), id),
    shareRoute.POST(request("POST", "/api/trips/x/share"), id),
    shareRoute.DELETE(request("DELETE", "/api/trips/x/share"), id),
  ]);
  expect(answers.map((r) => r.status)).toEqual(Array(11).fill(404));
});
