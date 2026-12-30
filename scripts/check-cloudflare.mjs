// Runs the built Worker (npm run build:cloudflare) in Cloudflare's local runtime and
// checks every route, then measures CPU per route. Local only and offline: every
// request the Worker sends out goes to the mocks below, and the secrets are made up.
//
//   npm run build:cloudflare && npm run build:place-hotels && npm run check:cloudflare
//
// --accounts checks and measures only accounts (docs/accounts.md), which are off in every other
// check: their secrets are missing.
// --mobile checks the maps in Chrome at 390 px (scripts/mobile-checks.mjs); with
// --shots=<folder> it also saves screenshots there, on the real map; --only=<words> runs the checks named so.
// --serve keeps the Worker running with the same mocks, to try it in a browser.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare, Response as MfResponse } from "miniflare";
import { runnerImport } from "vite";

const OUTPUT = path.resolve(".cloudflare/output/v1/workers/default");
const config = JSON.parse(await readFile(path.join(OUTPUT, "worker.config.json"), "utf8"));
const { timetablePage } = (await runnerImport(path.resolve("src/lib/timetable/fixtures/page.ts"), { configFile: false })).module;

// ---- Mocks for every outside service ----

const PASSWORD = "fake-preview:password";
const SECRETS = {
  PREVIEW_PASSWORD: PASSWORD,
  AGODA_SITE_ID: "99",
  AGODA_API_KEY: "fake-agoda-key",
  // As on the live Worker: still there, and never used (a call to Google is an unexpected one).
  GEMINI_API_KEY: "fake-gemini-key",
  TRAVELPAYOUTS_TOKEN: "fake-travelpayouts-token",
  TRAVELPAYOUTS_MARKER: "11111",
  TRAVELPAYOUTS_TRS: "22222",
  ORS_API_KEY: "fake-ors-key",
};
const sent = { "12go": 0, agoda: 0, prices: 0, links: 0, ai: 0, roads: 0, unexpected: [] };
const sentMail = [];
let twelveGoBlocks = false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slug = (name) => name.toLowerCase();

async function outside(request) {
  const url = new URL(request.url);
  if (url.hostname === "12go.asia") {
    sent["12go"]++;
    await wait(50);
    if (twelveGoBlocks) return new MfResponse("blocked", { status: 403 });
    const [, , , , from, to] = url.pathname.split("/");
    // 900 KB, like 12Go's largest pages: the leg's route, then many others.
    return new MfResponse(timetablePage(slug(from), slug(to ?? "nowhere")) + timetablePage("a", "b").repeat(780));
  }
  if (url.hostname === "affiliateapi7643.agoda.com") {
    sent.agoda++;
    assert.equal(request.headers.get("authorization"), `${SECRETS.AGODA_SITE_ID}:${SECRETS.AGODA_API_KEY}`);
    const { criteria } = await request.json();
    return MfResponse.json({ results: criteria.hotelId.map((hotelId) => ({ hotelId, dailyRate: 50, crossedOutRate: 0, currency: "USD" })) });
  }
  if (url.hostname === "api.travelpayouts.com") {
    assert.equal(request.headers.get("x-access-token"), SECRETS.TRAVELPAYOUTS_TOKEN);
    if (url.pathname === "/links/v1/create") {
      sent.links++;
      const { links } = await request.json();
      return MfResponse.json({ code: "success", result: { links: [{ url: links[0].url, code: "success", partner_url: "https://tp.media/r?x=1" }] } });
    }
    sent.prices++;
    await wait(50);
    const q = url.searchParams;
    return MfResponse.json({
      success: true,
      data: Array.from({ length: 30 }, (_, i) => ({ origin_airport: q.get("origin"), destination_airport: q.get("destination") ?? "CEB", price: 31 + i, transfers: 0, duration_to: 90 })),
    });
  }
  if (url.hostname === "api.heigit.org") {
    sent.roads++;
    assert.equal(request.headers.get("authorization"), SECRETS.ORS_API_KEY);
    await wait(50);
    return MfResponse.json({ routes: [{ summary: { distance: 41_300, duration: 3_950 } }] });
  }
  if (url.hostname === "api.resend.com") {
    assert.equal(request.headers.get("authorization"), "Bearer fake-resend-key");
    sentMail.push(await request.json());
    return MfResponse.json({ id: "1" });
  }
  sent.unexpected.push(url.origin + url.pathname);
  return new MfResponse("unexpected", { status: 599 });
}

/** Workers AI, behind Cloudflare's own binding code, which the runtime points at this address. */
let allocationUsed = false;
/** Workers AI down: every request to it fails. */
let aiDown = false;
const aiServer = createServer(async (request, response) => {
  sent.ai++;
  const asked = await text(request);
  await wait(50);
  const answer = (status, body) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (allocationUsed) return answer(429, { name: "AccountLimited", internalCode: 3036, description: "You have used up your daily free allocation of 10,000 neurons." });
  if (aiDown) return answer(500, { name: "InferenceUpstreamError", internalCode: 3043, description: "Internal server error." });
  const forWords = asked.includes("mentions") || asked.includes("knownFor");
  assert.equal(request.headers["mf-header-cf-consn-model-id"], forWords ? "@cf/openai/gpt-oss-120b" : "@cf/openai/gpt-oss-20b");
  const reply = (content) => answer(200, { choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 300, neurons: 49.1 } });
  if (asked.includes("mentions")) {
    return reply({ mentions: [{ written: "Siargao Island", name: "Siargao" }], country: "PH", days: null, month: null, interests: [] });
  }
  if (asked.includes("knownFor")) {
    return reply({ reasons: [{ placeId: "area-cebu-city", reason: "Lively bars and street food." }, { placeId: "agoda-1", reason: "Not ours." }] });
  }
  const options = ["Andaman", "Gulf", "Slow", "Mixed"].map((title, i) => ({
    title,
    summary: "Beaches.",
    stops: [["phuket", "krabi-ao-nang", "koh-lipe"], ["koh-lanta", "koh-lipe", "koh-phi-phi"], ["phuket", "koh-lanta", "koh-lipe"], ["koh-phi-phi", "koh-lipe", "phuket"]][i].map((placeId, n) => ({ placeId, nights: 7 + n })),
  }));
  return reply({ options });
}).listen(0, "127.0.0.1");
await once(aiServer, "listening");
aiServer.unref();

// ---- The Worker, as built ----

const bundle = path.join(OUTPUT, "bundle");
const files = (await readdir(bundle, { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile() && /\.m?js$/.test(f.name))
  .map((f) => path.join(f.parentPath, f.name))
  .sort((a, b) => (a === path.join(bundle, "index.js") ? -1 : b === path.join(bundle, "index.js") ? 1 : 0));
const state = await mkdtemp(path.join(tmpdir(), "sfp-cloudflare-"));
const logs = [];

const start = (extra = {}) =>
  new Miniflare(
    convertV4MiniflareOptions({
      name: config.name,
      rootPath: bundle,
      modulesRoot: bundle,
      modules: files.map((file) => ({ type: "ESModule", path: file })),
      compatibilityDate: config.compatibilityDate,
      compatibilityFlags: config.compatibilityFlags,
      bindings: { ...SECRETS, TWELVE_GO_PREFETCH: "on", TWELVE_GO_RESOLVER: "on", ...(!process.argv.includes("--serve") && { TWELVE_GO_FORM: "on" }) },
      ai: { binding: "AI", remoteProxyConnectionString: new URL(`http://127.0.0.1:${aiServer.address().port}`) },
      d1Databases: { DB: "accounts" },
      r2Buckets: { HOTELS: config.env.HOTELS.name },
      durableObjects: { SHARED: { className: "SharedState", useSQLite: true } },
      ratelimits: Object.fromEntries(
        Object.entries(config.env)
          .filter(([, b]) => b.type === "rate-limit")
          .map(([name, b]) => [name, { namespace_id: b.namespace, simple: b.simple }]),
      ),
      assets: {
        directory: path.join(OUTPUT, "assets"),
        binding: "ASSETS",
        // As in cloudflare.config.ts: the Worker answers everything, static files too.
        routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: config.assets.runWorkerFirst },
        assetConfig: { html_handling: "none", not_found_handling: "none" },
      },
      resourcePersistencePath: state,
      outboundService: outside,
      cf: false,
      log: new Log(LogLevel.ERROR),
      handleStructuredLogs: ({ level, message }) => logs.push(`${level}: ${message}`),
      ...extra,
    }),
  );

/** With what accounts need, and a database of its own that goes with the runtime. */
const ACCOUNTS = {
  bindings: { ...SECRETS, BETTER_AUTH_SECRET: "fake-kX92mQpL7vR4tZ8wB3nY6cD1sF5hJ0gA", RESEND_API_KEY: "fake-resend-key" },
  resourcePersistencePath: undefined,
};
async function makeTables(runtime) {
  const db = await runtime.getD1Database("DB");
  const files = (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort();
  const sql = (await Promise.all(files.map((f) => readFile(`migrations/${f}`, "utf8")))).join("\n").replace(/^\s*--.*$/gm, "");
  await db.batch(sql.split(";").filter((s) => s.trim()).map((s) => db.prepare(s)));
  return db;
}
async function startAccounts() {
  const runtime = start(ACCOUNTS);
  const url = await runtime.ready;
  return { runtime, url, db: await makeTables(runtime) };
}

let mf = start(process.argv.includes("--serve") ? { port: 8790 } : {});
let base = await mf.ready;
if (!process.argv.includes("--accounts")) await makeTables(mf); // the cron run cleans them
let visitor = 0;
const basic = (password, user = "anyone") => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
/** Each call is a new visitor unless given an address, so limits don't get in the way. */
const get = (url, { ip = `10.0.${visitor >> 8}.${visitor++ & 255}`, ...init } = {}) =>
  fetch(new URL(url, base), { redirect: "manual", ...init, headers: { authorization: basic(PASSWORD), ...init.headers, "cf-connecting-ip": ip } });
const post = (url, body, init) => get(url, { ...init, method: "POST", body: JSON.stringify(body) });

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const TRIP = `start=${day(40)}&end=${day(54)}&stops=agoda-9395:5,koh-lanta:5,koh-lipe:4&adults=2&currency=USD`;
const FLIGHT = `/api/flights?from=agoda-1622&to=agoda-4001&date=${day(40)}&adults=2`;
const LEG = "/api/timetable?from=phuket&to=koh-phi-phi";
const ROAD = "/api/road?from=area-loboc&to=area-panglao";
const IDEAS = { countryCode: "TH", startDate: day(40), endDate: day(61), interests: ["beaches"], pace: "balanced" };
const PRICES = { hotelIds: Array.from({ length: 20 }, (_, i) => i + 1), checkIn: day(40), checkOut: day(43), adults: 2, currency: "USD" };

const checks = [];
const check = (name, run) => checks.push([name, run]);

const EVERY_KIND = ["/", `/trip?${TRIP}`, "/suggest?country=TH", "/api/places?q=ubud", LEG, "/embed/12go-form?from=Kuta%20Lombok&to=Gili%20Trawangan&sub_id=sfp-leg", "/favicon.ico", "/nowhere", "/api/admin/12go-names"];
check("no password, no answer: pages, API, form, scripts, styles", async () => {
  const html = await (await get("/")).text();
  const files = html.match(/\/_next\/static\/[\w./-]+\.(?:css|js)/g);
  for (const url of [...EVERY_KIND, files[0], files.at(-1), "/vinext-client-entry-manifest.json"]) {
    const r = await get(url, { headers: { authorization: "" } });
    assert.equal(r.status, 401, url);
    assert.match(r.headers.get("www-authenticate"), /^Basic /);
    assert.equal(r.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(await r.text(), "Password needed", url);
  }
  assert.equal((await post("/api/suggest", IDEAS, { headers: { authorization: "" } })).status, 401);
  assert.deepEqual([sent["12go"], sent.ai], [0, 0]);
});
check("www, workers.dev and plain HTTP go to the site, before any password; the site itself is locked", async () => {
  const at = (url, init) => mf.dispatchFetch(url, { redirect: "manual", ...init });
  for (const origin of ["https://www.searchforparadise.com", "http://searchforparadise.com", "https://search-for-paradise.example.workers.dev"]) {
    const r = await at(`${origin}/trip?${TRIP}`);
    assert.deepEqual([r.status, r.headers.get("location")], [301, `https://searchforparadise.com/trip?${TRIP}`], origin);
    assert.equal(r.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(r.headers.get("www-authenticate"), null);
  }
  for (const url of EVERY_KIND) {
    const r = await at(`https://searchforparadise.com${url}`);
    assert.deepEqual([r.status, r.headers.get("x-robots-tag")], [401, "noindex, nofollow"], url);
    await r.text();
  }
});
check("every answer keeps search engines out", async () => {
  const html = await (await get("/")).text();
  for (const url of ["/", "/api/places?q=ubud", "/nowhere", html.match(/\/_next\/static\/[\w./-]+\.js/)[0]]) {
    assert.equal((await get(url)).headers.get("x-robots-tag"), "noindex, nofollow", url);
  }
});
check("wrong passwords lock out that address only, even with the right one after", async () => {
  const wrong = { ip: "198.51.100.7", headers: { authorization: basic("guess") } };
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await get("/", wrong)).status);
  assert.deepEqual(statuses, [...Array(9).fill(401), 429, 429, 429]);
  assert.equal((await get("/", { ip: "198.51.100.7" })).status, 429);
  assert.equal((await get("/", { ip: "198.51.100.8" })).status, 200);
});
check("trip page", async () => {
  const r = await get(`/trip?${TRIP}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Bangkok/);
  assert.match(html, /Koh Lanta/);
});
check("trip page without a trip goes back to the start", async () => {
  const r = await get("/trip");
  const html = await r.text();
  console.log(`    (status ${r.status}, location ${r.headers.get("location")}, refresh tag ${/http-equiv="refresh"/i.test(html)}, NEXT_REDIRECT ${html.includes("NEXT_REDIRECT")})`);
  assert.ok(r.headers.get("location") || html.includes("NEXT_REDIRECT") || /http-equiv="refresh"/i.test(html));
});
check("hotels page has the affiliate id from the Worker's environment", async () => {
  const r = await get(`/trip/hotels?${TRIP}&stop=1`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /cid\\?":\\?"99/);
});
check("the page's styles and scripts load", async () => {
  const html = await (await get(`/trip?${TRIP}`)).text();
  const files = [...new Set(html.match(/\/_next\/static\/[\w./-]+\.(?:css|js)/g))];
  assert.ok(files.some((f) => f.endsWith(".css")) && files.some((f) => f.endsWith(".js")), files.join());
  for (const file of files) {
    const r = await get(file);
    assert.equal(r.status, 200, file);
    assert.match(r.headers.get("cache-control"), /immutable/, file);
  }
});
check("titles, icons and the manifest are ours, as plain files behind the password", async () => {
  for (const [url, title] of [["/", "Search for Paradise"], ["/privacy", "Privacy · Search for Paradise"], [`/trip?${TRIP}`, "Your route · Search for Paradise"]]) {
    const html = await (await get(url)).text();
    assert.ok(html.includes(`<title>${title}</title>`), url);
    assert.ok(html.includes('alt="Search for Paradise"') && !/working title/i.test(html), url);
  }
  const used = (await (await get("/")).text()).matchAll(/\/((?:logo|icon|apple-touch-icon|favicon|manifest)[\w-]*\.\w+)/g);
  const files = await readdir("public");
  for (const [, file] of used) assert.ok(files.includes(file), file);
  for (const file of files) {
    const r = await get(`/${file}`);
    assert.equal(r.status, 200, file);
    assert.match(r.headers.get("content-type"), file.endsWith(".webmanifest") ? /manifest\+json/ : /^image\//, file);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), await readFile(`public/${file}`), file);
    assert.equal((await fetch(new URL(`/${file}`, base))).status, 401, file);
  }
});
check("home and suggest pages", async () => {
  for (const url of ["/", "/suggest?country=TH"]) assert.equal((await get(url)).status, 200);
});
check("hotels before the bucket is filled: 503, never an empty list", async () => {
  assert.equal((await get("/api/hotels?place=agoda-17193")).status, 503);
});
check("fill the bucket", async () => {
  const bucket = await mf.getR2Bucket("HOTELS");
  for (const id of ["agoda-17193", "agoda-725478", "area-kuta"]) {
    await bucket.put(`places/${id}.json`, await readFile(`.cloudflare/hotels/places/${id}.json`));
  }
});
check("hotels: Bali and a small place, from the bucket", async () => {
  const bali = await get("/api/hotels?place=agoda-17193");
  assert.equal(bali.status, 200);
  assert.equal(bali.headers.get("cache-control"), "private");
  assert.equal((await bali.json()).hotels.length, 500);
  assert.equal((await (await get("/api/hotels?place=agoda-725478")).json()).hotels.length, 6);
  assert.equal((await get("/api/hotels?place=nowhere")).status, 404);
});
check("hotel files have no address of their own", async () => {
  for (const url of ["/places/agoda-17193.json", "/hotels/places/agoda-17193.json", "/data/hotels/17193.json"]) {
    assert.equal((await get(url)).status, 404, url);
  }
});
const FORM = "/embed/12go-form?from=Kuta%20Lombok&to=Gili%20Trawangan&sub_id=sfp-leg";
const FORM_NOTICE = /when you open its search form on a route/;
check("12Go form: with TWELVE_GO_FORM on, and named in the privacy notice", async () => {
  const r = await get(FORM);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-security-policy"), "frame-ancestors 'self'");
  assert.equal((await get("/embed/12go-form?from=<script>")).status, 400);
  assert.match(await (await get("/privacy")).text(), FORM_NOTICE);
});
check("live prices (Agoda)", async () => {
  const { prices } = await (await post("/api/prices", PRICES)).json();
  assert.equal(prices.length, 20);
  assert.equal(prices[0].dailyRate, 50);
});
check("flights: 5 visitors at once share one lookup", async () => {
  const answers = await Promise.all(Array.from({ length: 5 }, async () => (await get(FLIGHT)).json()));
  for (const a of answers) assert.deepEqual([a.status, a.direct?.priceUsd, a.liveUrl], ["ok", 31, "https://tp.media/r?x=1"]);
  assert.equal(sent.prices, 2); // non-stop and any stops
});
check("AI suggestions: 5 visitors at once share one call", async () => {
  const answers = await Promise.all(Array.from({ length: 5 }, async () => (await post("/api/suggest", IDEAS)).json()));
  for (const a of answers) assert.ok(a.options?.length > 0, JSON.stringify(a).slice(0, 200));
  assert.equal(sent.ai, 1);
});
check("a trip in words: understood, then ideas from our list, each asked for once", async () => {
  const before = sent.ai;
  const prices = sent.prices;
  const ask = async (body) => (await Promise.all(Array.from({ length: 2 }, async () => (await post("/api/ideas", body)).json())))[1];
  const { understood } = await ask({ text: "I'd like to go to Siargao Island, can you suggest other places I can go" });
  assert.deepEqual(understood.anchors.map((p) => p.id), ["agoda-18041"]);
  const near = { anchorIds: ["agoda-18041"], countryCode: null, days: null, month: null, interests: [["nightlife"]] };
  // The places at once, asking nobody; then the same ones with the AI's words and flights.
  const quick = await ask({ ...near, quick: true });
  assert.ok(quick.more && quick.generatedBy === null && quick.ideas.every((i) => i.reason === null));
  assert.deepEqual([sent.ai, sent.prices], [before, prices]);
  const { ideas } = await ask(near);
  assert.deepEqual(ideas.map((i) => i.place.id), quick.ideas.map((i) => i.place.id));
  // Chosen by our tags; the AI only words them, and can add none.
  assert.ok(ideas.length >= 3 && ideas.every((i) => i.matches.includes("nightlife") && i.place.id !== "agoda-1"));
  assert.ok(ideas.some((i) => i.place.id === "area-cebu-city" && i.reason) && ideas.every((i) => i.from.km > 0 && i.from.how));
  // The flight data comes from the other object, asked for once.
  assert.ok(ideas.some((i) => i.from.flight && i.from.how.includes("(CEB)")), JSON.stringify(ideas.map((i) => i.from)));
  assert.equal(sent.prices, prices + 2);
  // The words were read from our own lists: only the reasons needed the AI.
  assert.equal(sent.ai, before + 1);
  assert.ok(logs.some((line) => line.includes("Workers AI reply") && line.includes("neuronsToday")));
  assert.ok(!logs.some((line) => line.includes("Siargao Island, can you")));
});
check("the AI down: a route from our own list, counted towards no limit, and the AI asked again next time", async () => {
  const trip = { countryCode: "PH", startDate: day(40), endDate: day(68), interests: ["diving", "island-hopping", "nature", "surf"], pace: "balanced" };
  const ask = async () => (await post("/api/suggest", trip, { ip: "203.0.113.40" })).json();
  aiDown = true;
  try {
    for (let i = 0; i < 7; i++) {
      const before = sent.ai;
      const { generatedBy, because, options } = await ask();
      assert.deepEqual([generatedBy, because, options.length], [null, "failed", 1]);
      assert.deepEqual(options[0].stops.map((s) => s.place.name), ["Moalboal", "Siquijor Island", "Camiguin", "Siargao Island"]);
      assert.equal(options[0].stops.reduce((sum, s) => sum + s.nights, 0), 28);
      assert.ok(sent.ai > before);
    }
  } finally {
    aiDown = false;
  }
});
check("the AI's free allocation used up: a calm answer, and it isn't asked again", async () => {
  const runtime = start({ resourcePersistencePath: undefined });
  allocationUsed = true;
  try {
    const url = await runtime.ready;
    const before = sent.ai;
    const headers = { authorization: basic(PASSWORD), "content-type": "application/json" };
    const answers = [];
    for (const body of [IDEAS, { ...IDEAS, pace: "packed" }]) {
      answers.push(await fetch(new URL("/api/suggest", url), { method: "POST", headers, body: JSON.stringify(body) }));
    }
    answers.push(await fetch(new URL("/api/ideas", url), { method: "POST", headers, body: JSON.stringify({ text: "somewhere warm and sunny" }) }));
    const kinds = await Promise.all(answers.map(async (r) => { const a = await r.json(); return a.because ?? a.error; }));
    // In the first ten minutes of a UTC day it may be about the day before.
    if (Date.now() % 86_400_000 < 600_000) return;
    assert.deepEqual(kinds, ["resting", "resting", "resting"]);
    // Where our own data has an answer, it is given.
    const near = await fetch(new URL("/api/ideas", url), { method: "POST", headers, body: JSON.stringify({ anchorIds: ["area-ubud"], countryCode: null, days: null, month: null, interests: [["nightlife"]] }) });
    const { generatedBy, ideas } = await near.json();
    assert.deepEqual([near.status, generatedBy, ideas[0].place.id, ideas[0].reason], [200, null, "area-canggu", null]);
    assert.equal(sent.ai, before + 1);
  } finally {
    allocationUsed = false;
    await runtime.dispose();
  }
});
check("timetable: 5 visitors at once share one request", async () => {
  const answers = await Promise.all(Array.from({ length: 5 }, async () => (await get(LEG)).json()));
  for (const a of answers) assert.deepEqual([a.status, a.slugs], ["ok", { from: "phuket", to: "koh-phi-phi" }]);
  assert.equal(sent["12go"], 1);
});
check("roads: 5 visitors at once share one lookup, and island legs have none", async () => {
  const answers = await Promise.all(Array.from({ length: 5 }, async () => (await get(ROAD)).json()));
  for (const a of answers) assert.deepEqual(a, { road: { distanceKm: 41, driveTimeMin: 65 } });
  assert.equal((await get("/api/road?from=area-gili-trawangan&to=area-gili-air")).status, 404);
  assert.equal(sent.roads, 1);
});
check("with both 12Go jobs on, the cron run looks up one 12Go name, one timetable and five road legs, and the export has the name, behind the password", async () => {
  assert.deepEqual(config.triggers, [{ type: "scheduled", schedule: "*/15 * * * *" }]);
  const read = async (view) => (await get(`/api/admin/12go-names${view}`)).json();
  const before = await read("");
  const asked = sent["12go"];
  const roads = sent.roads;
  assert.equal((await (await mf.getWorker()).scheduled({ cron: "*/15 * * * *" })).outcome, "ok");
  assert.equal(sent["12go"], asked + 2);
  // A visit finds the timetable stored.
  const [, from, to] = logs.map((line) => /\[timetable\] (\S+) → (\S+): ok/.exec(line)).findLast(Boolean);
  assert.equal((await (await get(`/api/timetable?from=${from}&to=${to}`)).json()).status, "ok");
  assert.equal(sent["12go"], asked + 2);
  assert.equal(sent.roads, roads + 5);
  const stored = logs.flatMap((line) => /\[roads\] warm-up: (\S+)>(\S+) stored, 41 km, 65 min/.exec(line)?.slice(1) ?? []);
  assert.equal(stored.length, 10);
  // A visit finds it stored.
  assert.equal((await (await get(`/api/road?from=${stored[0]}&to=${stored[1]}`)).json()).road.distanceKm, 41);
  assert.equal(sent.roads, roads + 5);
  const after = await read("");
  assert.equal(after.length, before.length + 1);
  const added = after.find((e) => !before.some((b) => b.placeId === e.placeId));
  assert.deepEqual([added.status, added.source], ["ok", "runtime"]);
  const { recent, allPlaces } = await read("?view=progress");
  assert.equal(recent.length, 1);
  assert.ok(recent[0].includes(added.placeId) && allPlaces.confirmed > 100, recent[0]);
  assert.ok((await read("?view=lookups")).every((l) => l.outcome && l.date));
  assert.equal(logs.filter((line) => line.includes("[12go-resolver]")).length, 1);
  assert.equal((await get("/api/admin/12go-names?view=x")).status, 400);
});
check("by default the cron run asks 12Go nothing, still looks up five roads, a visitor's timetable works, and there is no 12Go form, nor a word of it in the privacy notice", async () => {
  const runtime = start({ bindings: SECRETS, resourcePersistencePath: undefined });
  try {
    const url = await runtime.ready;
    await makeTables(runtime);
    const asked = sent["12go"];
    const roads = sent.roads;
    assert.equal((await (await runtime.getWorker()).scheduled({ cron: "*/15 * * * *" })).outcome, "ok");
    assert.equal(sent["12go"], asked);
    assert.equal(sent.roads, roads + 5);
    assert.equal((await (await get(new URL(LEG, url))).json()).status, "ok");
    assert.ok(sent["12go"] > asked);
    assert.equal((await get(new URL(FORM, url))).status, 404);
    const notice = await (await get(new URL("/privacy", url))).text();
    assert.match(notice, /when you follow a link to them/);
    assert.doesNotMatch(notice, FORM_NOTICE);
  } finally {
    await runtime.dispose();
  }
});
check("accounts are off without their secrets", async () => {
  for (const url of ["/sign-in", "/sign-in/confirm?token=x", "/trips", "/totals", "/shared/x", "/api/auth/callback/google"]) {
    assert.equal((await get(url)).status, 404, url);
  }
  assert.equal((await post("/api/account/link", { email: "a@example.com" })).status, 404);
  assert.equal((await post("/api/trips", { trip: TRIP })).status, 404);
  assert.doesNotMatch(await (await get(`/trip?${TRIP}`)).text(), /Save trip/);
  assert.equal(config.env.DB.type, "d1");
  assert.equal((await get("/privacy")).status, 200);
});
check("without PREVIEW_PASSWORD everything is shut, whatever is sent", async () => {
  const others = { ...SECRETS };
  delete others.PREVIEW_PASSWORD;
  for (const bindings of [others, { ...others, PREVIEW_PASSWORD: "" }]) {
    const shut = start({ bindings, resourcePersistencePath: undefined });
    try {
      const url = await shut.ready;
      for (const path of [...EVERY_KIND, "/_next/static/x.js"]) {
        for (const authorization of ["", basic(""), basic("undefined"), basic(PASSWORD)]) {
          const r = await fetch(new URL(path, url), { headers: { authorization } });
          assert.deepEqual([r.status, await r.text()], [503, "Preview not configured"], path);
          assert.equal(r.headers.get("x-robots-tag"), "noindex, nofollow");
        }
      }
    } finally {
      await shut.dispose();
    }
  }
});
check("limits: per visitor, by CF-Connecting-IP; X-Forwarded-For changes nothing; only asking the AI counts", async () => {
  const before = sent.ai;
  const ask = async (body, i = 0, ip = "203.0.113.9") => (await post("/api/suggest", body, { ip, headers: { "x-forwarded-for": `198.51.100.${i}` } })).json().then((a) => a.because ?? (a.generatedBy ? "ai" : a.error));
  // Kept since the check above.
  for (let i = 0; i < 8; i++) assert.equal(await ask(IDEAS, i), "ai");
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push(await ask({ ...IDEAS, endDate: day(48 + i), pace: "relaxed" }, i));
  assert.deepEqual(statuses, ["ai", "ai", "ai", "ai", "ai", "busy"]);
  assert.equal(sent.ai, before + 5);
  assert.equal(await ask(IDEAS), "ai");
  assert.equal(await ask({ ...IDEAS, endDate: day(53), pace: "relaxed" }, 0, "203.0.113.10"), "ai");
});
check("a 12Go block stops every request, and outlives a restart, like the caches", async () => {
  twelveGoBlocks = true;
  const other = "/api/timetable?from=koh-lanta&to=koh-lipe";
  assert.equal((await (await get(other)).json()).status, "unavailable");
  twelveGoBlocks = false;
  const before = { ...sent };
  await mf.dispose();
  mf = start();
  base = await mf.ready;
  assert.equal((await (await get(other)).json()).status, "unavailable");
  assert.equal((await (await get(LEG)).json()).status, "ok");
  assert.equal((await (await get(FLIGHT)).json()).status, "ok");
  assert.equal((await (await get(ROAD)).json()).road.distanceKm, 41);
  assert.equal((await post("/api/suggest", IDEAS)).status, 200);
  assert.deepEqual({ ...sent }, before);
});

// ---- Accounts ----

const cookiesOf = (r) => r.headers.getSetCookie().filter((c) => !/max-age=0/i.test(c)).map((c) => c.split(";")[0]).join("; ");
/** A request from one of our own pages. */
const own = (method, url, { cookie, body, form, ...init } = {}) =>
  get(url, {
    ...init,
    method,
    headers: { origin: new URL(base).origin, ...(cookie && { cookie }), ...init.headers },
    body: form ? new URLSearchParams(form) : body && JSON.stringify(body),
  });
let mails = 0;
const askLink = (next, email = `test${++mails}@example.com`, init) => own("POST", "/api/account/link", { ...init, body: { email, next } });
async function newLink(next) {
  assert.equal((await askLink(next)).status, 200);
  return new URL(/^http\S+$/m.exec(sentMail.at(-1).text)[0]);
}
const codeIn = (mail) => /^\d{6}$/m.exec(mail.text)[0];
const typeCode = (email, code, init) => own("POST", "/api/account/code", { ...init, body: { email, code, next: "/trips" } });
const press = (url) => own("POST", "/api/account/confirm", { form: Object.fromEntries(url.searchParams) });

async function accountsFlow() {
  const next = `/trip?${TRIP}&save=1`;
  assert.match(await (await get(`/trip?${TRIP}`)).text(), /Save trip/);
  assert.equal((await own("POST", "/api/trips", { body: { trip: TRIP } })).status, 401);
  assert.equal((await get("/trips")).headers.get("location"), "/sign-in?next=/trips");

  const link = await newLink(next);
  assert.equal(sentMail.at(-1).to.length, 1);
  assert.ok(sentMail.at(-1).html.includes(`href="${link.href.replaceAll("&", "&amp;")}"`), "the same link in the HTML");
  assert.ok(!logs.some((line) => line.includes("token=")), "no link in the log");
  const page = await get(link.pathname + link.search);
  assert.match(await page.text(), /name="referrer" content="same-origin"/);
  const signedIn = await press(link);
  assert.deepEqual([signedIn.status, signedIn.headers.get("location")], [303, new URL(base).origin + next]);
  assert.match((await press(link)).headers.get("location"), /INVALID_TOKEN/);
  const cookie = cookiesOf(signedIn);

  const { id } = await (await own("POST", "/api/trips", { cookie, body: { trip: TRIP } })).json();
  assert.equal((await own("PATCH", `/api/trips/${id}`, { cookie, body: { title: "Honeymoon" } })).status, 200);
  const list = await get("/trips", { headers: { cookie } });
  assert.match(list.headers.get("cache-control"), /no-store/);
  assert.match(await list.text(), /Honeymoon/);
  const { token } = await (await own("POST", `/api/trips/${id}/share`, { cookie })).json();
  const shared = await (await get(`/shared/${token}`)).text();
  assert.match(shared, /Honeymoon/);
  assert.doesNotMatch(shared, /@example\.com/);
  assert.match(shared, /name="robots" content="noindex, nofollow"/);

  // Its owner changes it; anyone else signed in can only copy it.
  const text = async (url, asCookie) => (await get(url, { headers: { cookie: asCookie } })).text();
  const other = cookiesOf(await press(await newLink()));
  assert.match(await text(`/trip?${TRIP}&saved=${id}`, cookie), /Save changes/);
  assert.match(await text(`/trip?${TRIP}&saved=${id}`, other), /Save trip/);
  assert.match(await text(`/shared/${token}`, other), /Save a copy/);
  const edited = { trip: TRIP.replace("koh-lipe:4", "krabi-ao-nang:4") };
  assert.equal((await own("PATCH", `/api/trips/${id}`, { cookie: other, body: edited })).status, 404);
  assert.equal((await own("PATCH", `/api/trips/${id}`, { cookie, body: edited })).status, 200);
  assert.match(await text(`/shared/${token}`, ""), /Ao Nang/);
  assert.equal((await own("DELETE", `/api/trips/${id}/share`, { cookie })).status, 204);
  assert.equal((await get(`/shared/${token}`)).status, 404);

  // Limits: five a minute for a visitor, five an hour for an address whoever asks.
  const statuses = async (count, ask) => {
    const all = [];
    for (let i = 0; i < count; i++) all.push((await ask()).status);
    return all;
  };
  // The minute can turn over once during the loop.
  assert.ok((await statuses(11, () => askLink(undefined, undefined, { ip: "203.0.113.50" }))).includes(429));
  assert.deepEqual(await statuses(6, () => askLink(undefined, "busy@example.com")), [200, 200, 200, 200, 200, 429]);

  // The code in the same email: once, and not after too many wrong ones for an address.
  await newLink();
  const mail = sentMail.at(-1);
  const coded = await typeCode(mail.to[0], codeIn(mail));
  assert.deepEqual([coded.status, await coded.json()], [200, { next: "/trips" }]);
  assert.equal((await get("/trips", { headers: { cookie: cookiesOf(coded) } })).status, 200);
  assert.equal((await typeCode(mail.to[0], codeIn(mail))).status, 400);
  assert.match((await press(new URL(/^http\S+$/m.exec(mail.text)[0]))).headers.get("location"), /INVALID_TOKEN/);
  assert.ok(!logs.some((line) => line.includes(codeIn(mail))), "no code in the log");
  // One wrong code is counted above.
  assert.deepEqual(await statuses(11, () => typeCode(mail.to[0], "000000")), [...Array(9).fill(400), 429, 429]);

  assert.equal((await own("DELETE", "/api/account", { cookie })).status, 204);
  assert.equal((await get("/trips", { headers: { cookie } })).status, 307);
}

/** The daily totals: counted without a trace of who, and shown only to hello@. */
async function countsFlow({ db }) {
  const send = (event, init) => get("/api/count", { method: "POST", body: event, ...init, headers: { origin: new URL(base).origin, ...init?.headers } });
  // Saved and shared above, by the server.
  const { results: before } = await db.prepare("SELECT event, sum(count) AS n FROM daily_counts GROUP BY event ORDER BY event").all();
  assert.deepEqual(before, [{ event: "trip-saved", n: 1 }, { event: "trip-shared", n: 1 }]);
  await Promise.all(Array.from({ length: 5 }, () => send("click-agoda")));
  assert.deepEqual([(await send("trip-saved")).status, (await send("click-agoda", { headers: { origin: "https://elsewhere.example" } })).status], [400, 403]);
  const { results } = await db.prepare("SELECT * FROM daily_counts WHERE event = 'click-agoda'").all();
  assert.deepEqual(results.map((r) => [Object.keys(r).join(), r.count]), [["day,event,count", 5]]);
  const statuses = [];
  for (let i = 0; i < 130; i++) statuses.push((await send("place-added", { ip: "203.0.113.90" })).status);
  assert.ok(statuses.includes(429));

  const titleOf = async (r) => /<title>.*?<\/title>/.exec(await r.text())?.[0];
  const missing = await titleOf(await get("/nowhere"));
  for (const cookie of ["", cookiesOf(await press(await newLink()))]) {
    const r = await get("/totals", { headers: { cookie } });
    assert.deepEqual([r.status, await titleOf(r)], [404, missing]);
  }
  assert.equal((await askLink("/trips", "hello@searchforparadise.com")).status, 200);
  const owner = cookiesOf(await press(new URL(/^http\S+$/m.exec(sentMail.at(-1).text)[0])));
  const page = await get("/totals", { headers: { cookie: owner } });
  assert.deepEqual([page.status, page.headers.get("x-robots-tag")], [200, "noindex, nofollow"]);
  assert.match(page.headers.get("cache-control"), /no-store/);
  assert.match(await page.text(), /Daily totals[\s\S]*All time[\s\S]*<td[^>]*>5<\/td>/);
}

async function feedbackFlow({ db }) {
  const before = sentMail.length;
  const body = { tryingTo: "Plan Lombok", message: "The map jumps.", email: "ann@example.com", rating: 4, page: "/trip?start=2027-01-01", browser: "Chrome 161 on Mac" };
  assert.equal((await own("POST", "/api/feedback", { body, headers: { origin: "https://elsewhere.example" } })).status, 403);
  assert.equal((await own("POST", "/api/feedback", { body: { ...body, leaveEmpty: "x" } })).status, 200);
  assert.equal((await own("POST", "/api/feedback", { body: { ...body, message: " " } })).status, 400);
  assert.equal((await own("POST", "/api/feedback", { body, ip: "203.0.113.77" })).status, 200);
  const { results } = await db.prepare("SELECT * FROM feedback").all();
  assert.equal(results.length, 1);
  assert.deepEqual([results[0].page_path, results[0].email, results[0].rating], ["/trip", "ann@example.com", 4]);
  assert.doesNotMatch(JSON.stringify(results), /203\.0\.113|start=/);
  assert.equal(sentMail.length, before + 1);
  assert.deepEqual([sentMail.at(-1).to, sentMail.at(-1).reply_to], [["hello@searchforparadise.com"], "ann@example.com"]);
  // The minute can turn over once during the loop.
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await own("POST", "/api/feedback", { body, ip: "203.0.113.78" })).status);
  assert.ok(statuses.includes(429), statuses.join());
}

/** What the cron run deletes. */
async function accountsCron({ runtime, db }) {
  await db.prepare("UPDATE feedback SET created = '2020-01-01T00:00:00.000Z'").run();
  await db.prepare(`UPDATE "verification" SET "expiresAt" = '2020-01-01T00:00:00.000Z'`).run();
  assert.equal((await (await runtime.getWorker()).scheduled({ cron: "*/15 * * * *" })).outcome, "ok");
  assert.equal(await db.prepare(`SELECT count(*) AS n FROM "verification"`).first("n"), 0);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM feedback").first("n"), 0);
}

async function measureAccounts() {
  const cookie = cookiesOf(await press(await newLink()));
  const trips = Array.from({ length: 10 }, (_, i) => TRIP.replace("koh-lanta:5,koh-lipe:4", `koh-lanta:${i + 1},koh-lipe:2,krabi-ao-nang:2,phuket:2`));
  const { id } = await (await own("POST", "/api/trips", { cookie, body: { trip: trips[0] } })).json();
  const { token } = await (await own("POST", `/api/trips/${id}/share`, { cookie })).json();
  const links = [];
  for (let i = 0; i < 110; i++) links.push(await newLink());

  const codes = [];
  for (let i = 0; i < 110; i++) {
    await newLink();
    codes.push([sentMail.at(-1).to[0], codeIn(sentMail.at(-1))]);
  }

  const pid = runtimePid();
  const cpuPer = async (calls) => {
    for (const [i, call] of calls.entries()) {
      if (i === 10) calls.before = cpuOf(pid);
      const r = await call();
      await r.arrayBuffer();
      assert.ok(r.status < 400, `${r.url}: ${r.status}`);
    }
    return (cpuOf(pid) - calls.before) / (calls.length - 10);
  };
  const times = (call, count = 210) => Array.from({ length: count }, (_, i) => () => call(i));
  const rows = {
    "GET /favicon.ico (the local server itself)": times(() => get("/favicon.ico")),
    "ask for a sign-in link": times(() => askLink(), 110),
    "sign in (the button)": links.map((url) => () => press(url)),
    "sign in (the code)": codes.map(([email, code]) => () => typeCode(email, code)),
    "session check (stop sharing a trip that isn't there)": times(() => own("DELETE", "/api/trips/none/share", { cookie })),
    "save a trip": times((i) => own("POST", "/api/trips", { cookie, body: { trip: trips[i % 10] } })),
    "GET /trips (10 trips of 5 stops)": times(() => get("/trips", { headers: { cookie } })),
    "GET /shared/[token]": times(() => get(`/shared/${token}`)),
    "GET /trip, to compare": times(() => get(`/trip?${TRIP}`)),
  };
  console.log("\nAccounts: CPU per request in ms, with the local server's own share");
  for (const [name, calls] of Object.entries(rows)) console.log(`  ${(await cpuPer(calls)).toFixed(1).padStart(6)}  ${name}`);
}

/** The first request after a start also loads the code it needs, Better Auth's included. */
async function measureAccountsStart() {
  const first = { "GET /trip": () => get(`/trip?${TRIP}`), "ask for a link": () => askLink(), "GET /trips": () => get("/trips", { headers: { cookie: "better-auth.session_token=x.y" } }), "GET /shared/[token]": () => get("/shared/x") };
  for (const [name, call] of Object.entries(first)) {
    const times = [];
    for (let i = 0; i < 4; i++) {
      const { runtime, url } = await startAccounts();
      base = url;
      const pid = runtimePid();
      const before = cpuOf(pid);
      await (await call()).arrayBuffer();
      times.push(cpuOf(pid) - before);
      await runtime.dispose();
    }
    console.log(`First ${name} after a start: ${times.map((t) => t.toFixed(0)).join(", ")} ms`);
  }
}

// ---- CPU ----

/** The runtime process's CPU time so far, in ms (macOS and Linux). */
function cpuOf(pid) {
  const [minutes, seconds] = execFileSync("ps", ["-o", "time=", "-p", String(pid)], { encoding: "utf8" }).trim().split(":").slice(-2);
  return (Number(minutes) * 60 + Number(seconds)) * 1000;
}
const runtimePid = () => {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,comm="], { encoding: "utf8" }).split("\n");
  const pids = rows.map((r) => r.trim().split(/\s+/)).filter(([, ppid, comm]) => Number(ppid) === process.pid && /workerd/.test(comm ?? ""));
  assert.equal(pids.length, 1, "one runtime process");
  return Number(pids[0][0]);
};

async function measure() {
  const REQUESTS = 300;
  let n = 0;
  const legs = ["koh-phi-phi", "koh-lanta", "krabi-ao-nang", "koh-lipe"].flatMap((a, _, all) => all.filter((b) => b !== a).map((b) => `/api/timetable?from=${a}&to=${b}`));
  const months = Array.from({ length: 10 }, (_, i) => day(40 + i * 31));
  const routes = {
    "GET /": () => get("/"),
    "GET /suggest": () => get("/suggest?country=TH"),
    "GET /trip": () => get(`/trip?${TRIP}`),
    "GET /trip/hotels": () => get(`/trip/hotels?${TRIP}&stop=1`),
    "GET /embed/12go-form": () => get("/embed/12go-form?from=Kuta%20Lombok&to=Gili%20Trawangan&sub_id=sfp-leg"),
    "GET /api/places": () => get("/api/places?q=ubud"),
    "GET /api/places/nearby": () => get("/api/places/nearby?near=area-ubud"),
    "GET /api/hotels (Bali)": () => get("/api/hotels?place=agoda-17193"),
    "GET /api/hotels (small)": () => get("/api/hotels?place=agoda-725478"),
    "POST /api/prices (20 new hotels)": () => post("/api/prices", { ...PRICES, hotelIds: PRICES.hotelIds.map((id) => id + 100 * ++n) }),
    "GET /api/flights (remembered)": () => get(FLIGHT),
    "GET /api/timetable (remembered)": () => get(LEG),
    "POST /api/suggest (remembered)": () => post("/api/suggest", IDEAS),
  };
  // Asked once each: these are remembered afterwards.
  const once = {
    "GET /api/flights (new)": months.map((date) => () => get(`/api/flights?from=agoda-1622&to=agoda-4001&date=${date}&adults=3`)),
    "GET /api/timetable (new, 900 KB page)": legs.map((url) => () => get(url)),
    "POST /api/suggest (new)": Array.from({ length: 10 }, (_, i) => () => post("/api/suggest", { ...IDEAS, endDate: day(55 + i), pace: "packed" })),
  };

  // A Worker that only says "ok", to subtract the cost of the local server itself.
  const empty = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch: () => new Response("ok") }', cf: false }));
  const appBase = base;
  base = await empty.ready;
  const cpuPer = async (pid, calls) => {
    const before = cpuOf(pid);
    for (const call of calls) {
      const response = await call();
      await response.arrayBuffer();
      assert.ok(response.status < 400, `${response.url}: ${response.status}`);
    }
    return (cpuOf(pid) - before) / calls.length;
  };
  // Two runtimes are running now: find this one as the newest.
  const newest = () =>
    Math.max(...execFileSync("ps", ["-axo", "pid=,ppid=,comm="], { encoding: "utf8" }).split("\n").map((r) => r.trim().split(/\s+/)).filter(([, ppid, comm]) => Number(ppid) === process.pid && /workerd/.test(comm ?? "")).map(([pid]) => Number(pid)));
  const emptyPid = newest();
  const okCall = () => get("/");
  await cpuPer(emptyPid, Array(REQUESTS).fill(okCall));
  const overhead = await cpuPer(emptyPid, Array(REQUESTS * 3).fill(okCall));
  await empty.dispose();
  base = appBase;

  const pid = runtimePid();
  const rows = [];
  for (const [name, calls] of Object.entries(once)) rows.push([name, await cpuPer(pid, calls), calls.length]);
  for (const [name, call] of Object.entries(routes)) {
    await cpuPer(pid, Array(30).fill(call)); // warm up
    rows.push([name, await cpuPer(pid, Array(REQUESTS).fill(call)), REQUESTS]);
  }
  console.log(`\nCPU per request in ms, less ${overhead.toFixed(2)} ms for the local server itself`);
  for (const [name, ms, count] of rows.sort((a, b) => b[1] - a[1])) {
    console.log(`  ${Math.max(0, ms - overhead).toFixed(1).padStart(6)}  ${name}  (${count} requests)`);
  }
}

/** The first page after a start also loads the code it needs. */
async function measureStart() {
  const times = [];
  for (let i = 0; i < 5; i++) {
    await mf.dispose();
    mf = start();
    base = await mf.ready;
    const pid = runtimePid();
    const before = cpuOf(pid);
    await (await get(`/trip?${TRIP}`)).arrayBuffer();
    times.push(cpuOf(pid) - before);
  }
  console.log(`\nFirst GET /trip after a start: ${times.map((t) => t.toFixed(0)).join(", ")} ms`);
}

if (process.argv.includes("--serve")) {
  const bucket = await mf.getR2Bucket("HOTELS");
  for (const file of await readdir(".cloudflare/hotels/places")) {
    await bucket.put(`places/${file}`, await readFile(`.cloudflare/hotels/places/${file}`));
  }
  console.log(`${base}  (any username, password ${PASSWORD}; Ctrl+C stops it)`);
  await new Promise((resolve) => ["SIGINT", "SIGTERM"].forEach((signal) => process.once(signal, resolve)));
  await mf.dispose();
  await rm(state, { recursive: true, force: true });
  process.exit(0);
}

if (process.argv.includes("--accounts")) {
  await mf.dispose();
  const accounts = await startAccounts();
  base = accounts.url;
  try {
    await accountsFlow();
    await countsFlow(accounts);
    await feedbackFlow(accounts);
    await accountsCron(accounts);
    console.log("  ok    accounts, daily totals and feedback: every flow, the limits and the cron clean-up");
    if (!process.argv.includes("--no-cpu")) await measureAccounts();
  } catch (error) {
    console.log(`Worker log:\n${logs.slice(-15).join("\n").replace(/token=[^&]*/g, "token=…")}`);
    throw error;
  } finally {
    await accounts.runtime.dispose();
    await rm(state, { recursive: true, force: true });
  }
  if (!process.argv.includes("--no-cpu")) await measureAccountsStart();
  process.exit(0);
}

if (process.argv.includes("--mobile")) {
  await mf.dispose();
  const accounts = await startAccounts();
  base = accounts.url;
  await (await accounts.runtime.getR2Bucket("HOTELS")).put("places/area-ubud.json", await readFile(".cloudflare/hotels/places/area-ubud.json"));
  const { mobileChecks } = await import("./mobile-checks.mjs");
  try {
    const cookie = cookiesOf(await press(await newLink()));
    const save = async (trip) => (await (await own("POST", "/api/trips", { cookie, body: { trip } })).json()).id;
    const share = async (id) => (await (await own("POST", `/api/trips/${id}/share`, { cookie })).json()).token;
    const shots = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
    process.exitCode = (await mobileChecks({ base, db: accounts.db, password: PASSWORD, cookie, save, share, day, shots, lastCode: () => codeIn(sentMail.at(-1)), lastHtml: () => sentMail.at(-1).html, only: process.argv.find((a) => a.startsWith("--only="))?.slice(7) })) ? 1 : 0;
  } finally {
    await accounts.runtime.dispose();
    await rm(state, { recursive: true, force: true });
  }
  process.exit();
}

let failed = 0;
try {
  for (const [name, run] of checks) {
    try {
      await run();
      console.log(`  ok    ${name}`);
    } catch (error) {
      failed++;
      console.log(`  FAIL  ${name}\n        ${error.message.split("\n").slice(0, 6).join("\n        ")}`);
    }
  }
  if (sent.unexpected.length) {
    failed++;
    console.log(`  FAIL  requests to addresses without a mock: ${[...new Set(sent.unexpected)].join(", ")}`);
  }
  const secret = logs.find((line) => Object.values(SECRETS).some((s) => s.startsWith("fake") && line.includes(s)));
  if (secret) {
    failed++;
    console.log("  FAIL  a secret was logged");
  }
  if (failed || process.argv.includes("--logs")) console.log(`\nWorker log:\n${[...new Set(logs)].slice(-40).join("\n")}`);
  if (!failed && !process.argv.includes("--no-cpu")) {
    // A fresh start without the block, for the timetable lookups.
    await mf.dispose();
    await rm(path.join(state, "do"), { recursive: true, force: true });
    mf = start();
    base = await mf.ready;
    await Promise.all([get(FLIGHT), get(LEG), post("/api/suggest", IDEAS)]);
    await measure();
    await measureStart();
  }
} finally {
  await mf.dispose();
  await rm(state, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
