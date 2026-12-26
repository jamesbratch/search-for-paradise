// What a traveller would find on every likely leg: 12Go names, recent flight prices and
// hotels. A report only: the app doesn't use it.
//
//   npm run audit:coverage                     # asks Travelpayouts for what isn't cached
//   npm run audit:coverage -- --plan           # counts the requests, sends none
//   npm run audit:coverage -- --month=2027-04  # legs in another month (default: 2 months ahead)
//
// Writes reports/coverage.csv (every leg) and reports/coverage-summary.md. Never asks 12Go
// or Agoda. Travelpayouts gets one search without a date per airport pair, about 90 a
// minute (its limit is 600) and at most MAX_REQUESTS_A_DAY; each answer is added to
// reports/coverage-flights.jsonl, so a run that stops carries on from there next time.

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";
import { csv } from "./audit-12go.mjs";

export const NEAR_KM = 300;
export const FLIGHT_KM = 1500;
export const TOP_EMPTY = 40;
export const MAX_REQUESTS_A_DAY = 3000;
const GAP_MS = 400;
/** Recent searches move on: an answer this old is asked for again. */
export const CACHE_DAYS = 7;
const PRICES_URL = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
const CACHE_FILE = "reports/coverage-flights.jsonl";
const DAY_MS = 86_400_000;

/** The card's tiers without a 12Go timetable (leg-transport.ts). */
export const TIERS = ["flight", "road", "boat"];

/**
 * Every pair of places in one country within 300 km, and every pair within 1,500 km in
 * any countries with an airport at both ends. `flight` is the card's own test (buildLeg);
 * `ends` is where the app searches, best first (flightEndsFor).
 */
export function legsOf(places, { buildLeg, legTransport, transportFor, flightEndsFor, distanceKm }) {
  const legs = [];
  for (const [i, a] of places.entries()) {
    for (const b of places.slice(i + 1)) {
      const km = distanceKm(a.place, b.place);
      const [fromTransport, toTransport] = [transportFor(a.place.id), transportFor(b.place.id)];
      const near = a.place.countryCode === b.place.countryCode && km <= NEAR_KM;
      const flown = fromTransport.airport && toTransport.airport && km <= FLIGHT_KM;
      if (!near && !flown) continue;
      const leg = buildLeg({ from: a.place, to: b.place, fromTransport, toTransport, date: "2027-01-01" });
      const { flight, guide } = leg;
      const { tier, secondaryCta } = legTransport({ leg });
      const names = Number(fromTransport.twelveGoSlug !== null) + Number(toTransport.twelveGoSlug !== null);
      legs.push({
        a,
        b,
        km,
        twelveGo: guide === "local" ? "local trip" : ["neither", "one end", "timetable possible"][names],
        // What the card shows unless 12Go has a timetable, which only asking it can tell.
        tier,
        klook: secondaryCta?.provider === "klook",
        // 12Go's timetables take one country per route; a missing name is still tried by its spellings.
        timetable: a.place.countryCode !== b.place.countryCode ? "never" : names === 2 ? "names known" : "name missing",
        ends: flight && [flightEndsFor(a.place.id), flightEndsFor(b.place.id)],
      });
    }
  }
  return legs;
}

/** "SWL", or "CGK+HLP" for a city searched as one. */
const endKey = (end) => end.airports.map((a) => a.iata).join("+");

/**
 * The search for a leg, as the app makes it: at each end the first airport not known to be
 * silent, from the first by alphabet to the other whichever way round the leg goes. Null
 * when it isn't a flight leg, or no two different airports are left.
 */
export function searchOf({ a, b, ends }, silent) {
  if (!ends) return null;
  const [from, to] = ends.map((list, i) => {
    const end = list.find((e) => !silent.has(endKey(e)));
    return end && { end, key: endKey(end), replaced: end !== list[0], market: [a, b][i].place.countryCode.toLowerCase() };
  });
  if (!from || !to || from.end.airports.some((x) => to.end.airports.some((y) => y.iata === x.iata))) return null;
  const [first, second] = [from, to].sort((x, y) => x.key.localeCompare(y.key));
  return {
    key: `${first.key}-${second.key}`,
    origin: first.end.code,
    destination: second.end.code,
    airports: [first, second].map((e) => e.end.airports.map((x) => x.iata)),
    market: first.market,
    replaced: [from, to].filter((e) => e.replaced).map((e) => e.key),
  };
}

/** One search per airport pair. */
export function airportPairs(legs, silent = new Set()) {
  const pairs = new Map();
  for (const leg of legs) {
    const search = searchOf(leg, silent);
    if (search) pairs.set(search.key, search);
  }
  return [...pairs.values()];
}

/**
 * Searches from and to one airport alone, for each end that has another airport to turn
 * to and no ticket on any pair asked: is it silent, or only quiet on these routes?
 */
export function quietEnds(legs, silent, answers) {
  const quiet = new Map();
  const heard = new Set();
  for (const leg of legs) {
    const search = searchOf(leg, silent);
    if (!search) continue;
    leg.ends.forEach((list, i) => {
      const end = list.find((e) => !silent.has(endKey(e)));
      if (answers.get(search.key)?.length) heard.add(endKey(end));
      else if (end !== list.at(-1)) quiet.set(endKey(end), { end, market: [leg.a, leg.b][i].place.countryCode.toLowerCase() });
    });
  }
  return [...quiet]
    .filter(([key]) => !heard.has(key))
    .map(([key, { end, market }]) => ({
      key,
      searches: [
        { key: `${key}>*`, origin: end.code, market },
        { key: `*>${key}`, destination: end.code, market },
      ],
    }));
}

/**
 * Where a ticket changes, from the airports in its link ("…650PQCSGNVCS_…"); null when
 * they don't fit the ticket's own ends and number of stops. A stop has two airports when
 * the traveller must cross the city between them (KUL and SZB).
 */
export function changesOf({ link, origin_airport, destination_airport, transfers }) {
  const codes = /[?&]t=[A-Z0-9]*?\d([A-Z]+)_/.exec(link ?? "")?.[1];
  if (!codes || codes.length % 3) return null;
  const airports = codes.match(/.{3}/g);
  if (airports.length < transfers + 2 || airports.length > 2 * transfers + 2) return null;
  return airports[0] === origin_airport && airports.at(-1) === destination_airport ? airports.slice(1, -1) : null;
}

/** What to keep of an answer: the tickets between those airports, without their links. */
export const keep = (rows, { airports }) =>
  rows
    .filter((t) => (!airports || (airports[0].includes(t.origin_airport) && airports[1].includes(t.destination_airport))) && t.departure_at && t.price > 0)
    .map((t) => ({ day: t.departure_at.slice(0, 10), price: t.price, stops: t.transfers, via: t.transfers ? changesOf(t) : [] }));

/** As the card would: the month's tickets, else the nearest month's within 2 (nearbyMonths). */
export function flightStatus(tickets, month, nearbyMonths, today) {
  if (!tickets) return { status: "not asked yet", month: null, via: null, price: null };
  const thisMonth = today.slice(0, 7);
  for (const m of [month, ...nearbyMonths(month).filter((n) => n >= thisMonth)]) {
    const found = tickets.filter((t) => t.day.startsWith(m));
    if (!found.length) continue;
    const direct = found.filter((t) => t.stops === 0);
    const counts = new Map();
    for (const t of found) if (t.via?.length) counts.set(t.via.join("+"), (counts.get(t.via.join("+")) ?? 0) + 1);
    const via = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0].split("+") ?? null;
    return {
      status: direct.length ? "direct" : "connecting",
      month: m,
      via: direct.length ? null : via,
      price: Math.min(...(direct.length ? direct : found).map((t) => t.price)),
    };
  }
  return { status: "none", month: null, via: null, price: null };
}

/**
 * good: hotels at both ends, and flight prices for the month (a leg shown as a flight) or
 * both 12Go names (any other but a local trip, which needs neither). empty: no flight prices and not both names, so the card has
 * no times and no prices. partial: the rest.
 */
export function overall({ twelveGo, isFlight, flight, month, hotels }) {
  if (flight.status === "not asked yet") return "unknown";
  const names = twelveGo === "timetable possible" || twelveGo === "local trip";
  const prices = flight.month !== null;
  if (!names && !prices) return "empty";
  const travel = isFlight ? flight.month === month : names;
  return travel && hotels.every((n) => n > 0) ? "good" : "partial";
}

/** Popular at both ends: by the less popular end's hotels, then the other's. */
const byPopularity = (x, y) =>
  Math.min(y.a.hotels, y.b.hotels) - Math.min(x.a.hotels, x.b.hotels) ||
  Math.max(y.a.hotels, y.b.hotels) - Math.max(x.a.hotels, x.b.hotels);

export function audit({ legs, silent = new Set(), answers, month, today, nearbyMonths, hotelsOf }) {
  return legs.map((leg) => {
    const search = searchOf(leg, silent);
    const flight = leg.ends
      ? flightStatus(search ? answers.get(search.key) : [], month, nearbyMonths, today)
      : { status: "not a flight leg", month: null, via: null, price: null };
    const hotels = [hotelsOf(leg.a.place.id), hotelsOf(leg.b.place.id)];
    return { ...leg, search, prices: flight, hotels, overall: overall({ twelveGo: leg.twelveGo, isFlight: leg.ends !== null, flight, month, hotels }) };
  });
}

const flightLabel = (row, month) =>
  row.prices.month && row.prices.month !== month ? "nearby month" : row.prices.status;

export function csvRows(rows, month, cityOf) {
  return [
    ["from_id", "from", "from_country", "to_id", "to", "to_country", "km", "twelve_go", "timetable", "tier_without", "airports", "instead_of_nearest", "flight", "flight_type", "flight_month", "change_at", "from_usd", "from_hotels", "to_hotels", "overall"],
    ...rows.map((r) => [
      r.a.place.id, r.a.place.name, r.a.place.countryCode, r.b.place.id, r.b.place.name, r.b.place.countryCode, Math.round(r.km),
      r.twelveGo, r.timetable, r.tier, r.search?.key ?? "", r.search?.replaced.join(" "), flightLabel(r, month),
      r.prices.month ? r.prices.status : "", r.prices.month, r.prices.via?.map(cityOf).join(" + "), r.prices.price,
      ...r.hotels, r.overall,
    ]),
  ];
}

export function summary({ rows, month, today, pairs, answers, silent = new Set(), places, noHotels, allNoHotels, allPlaces }) {
  const percent = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : "0%");
  const table = (head, body) => [head, head.map(() => "---"), ...body].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
  const countries = [...new Set(places.map((p) => p.place.country))].toSorted();
  const share = (label, list, values, valueOf) => [
    label, list.length, ...values.map((v) => {
      const n = list.filter((r) => valueOf(r) === v).length;
      return `${n} (${percent(n, list.length)})`;
    }),
  ];
  const groups = [
    ...countries.map((c) => [c, (r) => r.a.place.country === c && r.b.place.country === c]),
    ["Between two countries", (r) => r.a.place.country !== r.b.place.country],
    ["**All**", () => true],
  ];
  const byGroup = (list, values, valueOf, head) =>
    table([head, "Legs", ...values], groups.map(([label, test]) => share(label, list.filter(test), values, valueOf)));
  const unrated = rows.some((r) => r.overall === "unknown") ? ["unknown"] : [];
  const flights = rows.filter((r) => r.ends);
  const empty = rows.filter((r) => r.overall === "empty").toSorted(byPopularity);
  const noTickets = pairs.filter((p) => answers.get(p.key)?.length === 0);
  const usedBy = new Map();
  for (const r of flights) if (r.search) usedBy.set(r.search.key, (usedBy.get(r.search.key) ?? 0) + 1);
  const outside = flights.filter((r) => r.prices.status === "none" && answers.get(r.search?.key)?.length).length;
  const replaced = flights.filter((r) => r.search?.replaced.length);
  const priced = (list) => list.filter((r) => r.prices.month).length;
  const name = (p) => `${p.place.name} (${p.place.countryCode})`;
  return `# Coverage, ${today}, for legs in ${month}

${places.length} traveller places, ${rows.length} legs: same country within ${NEAR_KM} km, or any countries within ${FLIGHT_KM} km with an airport at both ends.

- **good**: hotels at both ends, and flight prices for ${month} (legs shown as flights) or both 12Go names (the others). A local trip under 25 km needs neither.
- **partial**: prices from a nearby month only, both 12Go names but no flight prices on a flight leg, or an end without hotels.
- **empty**: no flight prices and not both 12Go names: the card has no times and no prices.

"Timetable possible" means both 12Go names are known, not that 12Go runs the route. Each airport pair was searched one way only, so the other way may differ.

## Overall

${byGroup(rows, ["good", "partial", "empty", ...unrated], (r) => r.overall, "Country")}

## 12Go names

${byGroup(rows, ["timetable possible", "one end", "neither", "local trip"], (r) => r.twelveGo, "Country")}

## Card tiers

A card shows 12Go's timetable when there is one, else the tier it falls in. Which legs have one is known only when 12Go is asked: likeliest with both names known, possible with one missing (the app tries its spellings), never between two countries.

${table(["Without a timetable", "Legs", "Names known", "Name missing", "Two countries", "Klook link"], TIERS.map((tier) => {
    const list = rows.filter((r) => r.tier === tier);
    const count = (timetable) => list.filter((r) => r.timetable === timetable).length;
    return [tier, list.length, count("names known"), count("name missing"), count("never"), list.filter((r) => r.klook).length];
  }))}

## Flight prices, on the legs the app shows as flights

${byGroup(flights, ["direct", "connecting", "nearby month", "none", ...(unrated.length ? ["not asked yet"] : [])], (r) => flightLabel(r, month), "Country")}

${outside} of the legs with none have tickets in months further away.

## Top ${TOP_EMPTY} empty legs, by the hotels at the less popular end

${table(["", "Leg", "km", "12Go names", "Airports", "Hotels"], empty.slice(0, TOP_EMPTY).map((r, i) => [i + 1, `${name(r.a)} – ${name(r.b)}`, Math.round(r.km), r.twelveGo, r.ends ? (r.search?.key ?? "none left") : "not a flight leg", `${r.a.hotels} / ${r.b.hotels}`]))}

${empty.length} empty legs in all.

## Airport pairs with no flight data in any month

${noTickets.length} of ${pairs.filter((p) => answers.has(p.key)).length} pairs asked (${pairs.length} in all). With the number of legs that use each:

${noTickets.map((p) => `${p.key} (${usedBy.get(p.key) ?? 0})`).join(", ") || "None."}

Airports with no flight data at all, or unknown to Travelpayouts: ${[...silent].join(", ") || "none"}. The next nearest airport stands in on ${replaced.length} legs, of which ${priced(replaced)} have prices.

## Places with no hotel data

Traveller places: ${noHotels.map(name).join(", ") || "none"}.

All places: ${allNoHotels.length} of ${allPlaces}${allNoHotels.length ? `: ${allNoHotels.map(name).join(", ")}` : ""}.
`;
}

/** The cache file's lines: answers still fresh, and how many requests were sent today. */
export function readCache(text, now) {
  const answers = new Map();
  const today = new Date(now).toISOString().slice(0, 10);
  const unknown = new Set();
  let sentToday = 0;
  for (const line of text.split("\n")) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // empty, or cut short when a run was stopped
    }
    if (entry.at.startsWith(today) && !entry.skipped) sentToday++;
    if (!entry.tickets || now - Date.parse(entry.at) >= CACHE_DAYS * DAY_MS) continue;
    answers.set(entry.key, entry.tickets);
    if (entry.unknown) unknown.add(entry.unknown);
  }
  return { answers, unknown, sentToday };
}

/**
 * Asks for each pair in turn; stops at the day's cap, a 429 or 3 failures in a row. An
 * airport Travelpayouts doesn't know (added to `unknown`) is asked about once.
 */
export async function askAll(pairs, { token, unknown = new Set(), fetchFn = fetch, record, left, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  let sent = 0;
  let failures = 0;
  for (const pair of pairs) {
    const notKnown = [pair.origin, pair.destination].find((iata) => unknown.has(iata));
    if (notKnown) {
      await record({ key: pair.key, at: new Date(now()).toISOString(), tickets: [], unknown: notKnown, skipped: true });
      continue;
    }
    if (sent >= left) return { sent, stopped: `today's ${MAX_REQUESTS_A_DAY} requests are used` };
    if (sent) await wait(GAP_MS);
    const url = new URL(PRICES_URL);
    url.search = new URLSearchParams({
      ...(pair.origin && { origin: pair.origin }),
      ...(pair.destination && { destination: pair.destination }),
      one_way: "true",
      direct: "false",
      currency: "usd",
      market: pair.market,
      sorting: "price",
      limit: "1000",
    }).toString();
    const at = new Date(now()).toISOString();
    let tickets = null;
    let problem = null;
    let code;
    let pause = 0;
    sent++;
    try {
      // The token goes in this header only: never in a URL, a file or the output.
      const response = await fetchFn(url, { headers: { "X-Access-Token": token }, signal: AbortSignal.timeout(20_000) });
      if (response.ok) {
        const body = await response.json();
        if (body.success === true && Array.isArray(body.data)) tickets = keep(body.data, pair);
        else problem = "unexpected answer";
      } else {
        problem = `HTTP ${response.status}`;
        code = response.status === 400 ? /unknown location code\W+([A-Z]{3})/.exec(await response.text())?.[1] : undefined;
        if (code) {
          unknown.add(code);
          [tickets, problem] = [[], null];
        }
      }
      // Someone else (the live app) may be using the same limit: leave half of it alone.
      const [limit, remaining, reset] = ["X-Rate-Limit", "X-Rate-Limit-Remaining", "X-Rate-Limit-Reset"].map((h) => Number(response.headers.get(h) ?? NaN));
      if (remaining < limit / 2) pause = Math.min(reset > 0 ? reset : 60, 120) * 1000;
    } catch (error) {
      problem = error?.name === "TimeoutError" ? "timeout" : "error";
    }
    await record({ key: pair.key, at, ...(tickets ? { tickets } : { problem }), ...(code && { unknown: code }) });
    if (problem === "HTTP 429") return { sent, stopped: "Travelpayouts said too many requests (429)" };
    if (problem === "HTTP 401" || problem === "HTTP 403") return { sent, stopped: `Travelpayouts refused the token (${problem})` };
    failures = problem ? failures + 1 : 0;
    if (failures === 3) return { sent, stopped: `3 failures in a row (${problem})` };
    if (pause) await wait(pause);
    if (sent % 100 === 0) console.log(`${sent} requests sent`);
  }
  return { sent, stopped: null };
}

async function main() {
  const options = process.argv.slice(2);
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const ahead = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) + 1, 1)).toISOString().slice(0, 7);
  const month = options.find((o) => o.startsWith("--month="))?.slice(8) ?? ahead;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("--month must look like 2027-04");

  const load = async (file) => (await runnerImport(path.resolve(file), { configFile: false })).module;
  const { coveragePlaces } = await load("src/lib/timetable/coverage.ts");
  const { buildLeg } = await load("src/lib/legs.ts");
  const { legTransport } = await load("src/lib/leg-transport.ts");
  const { flightEndsFor, transportFor } = await load("src/lib/transport.ts");
  const { distanceKm } = await load("src/lib/geo.ts");
  const { nearbyMonths } = await load("src/lib/flights/service.ts");
  const { flightCity } = await load("src/lib/flights/cities.ts");
  const { getHotels } = await load("src/lib/hotels.ts");

  const places = coveragePlaces.filter((p) => p.traveller);
  const legs = legsOf(places, { buildLeg, legTransport, transportFor, flightEndsFor, distanceKm });
  await mkdir("reports", { recursive: true });
  const { answers, unknown, sentToday } = readCache(await readFile(CACHE_FILE, "utf8").catch(() => ""), now);
  const token = process.env.TRAVELPAYOUTS_TOKEN;
  let left = Math.max(0, MAX_REQUESTS_A_DAY - sentToday);
  let total = 0;
  /** Asks for what isn't cached; false when it had to stop. */
  const ask = async (searches) => {
    const missing = searches.filter((p) => !answers.has(p.key));
    console.log(`${searches.length} searches: ${searches.length - missing.length} cached, ${missing.length} to ask (about ${Math.ceil((missing.length * (GAP_MS + 300)) / 60_000)} min)`);
    if (options.includes("--plan")) return missing.length === 0;
    if (!missing.length) return true;
    if (!token) throw new Error("TRAVELPAYOUTS_TOKEN is not set");
    const { sent, stopped } = await askAll(missing, {
      token,
      unknown,
      left,
      record: async (entry) => {
        if (entry.tickets) answers.set(entry.key, entry.tickets);
        await appendFile(CACHE_FILE, `${JSON.stringify(entry)}\n`);
      },
    });
    left -= sent;
    total += sent;
    if (stopped) console.log(`Stopped: ${stopped}. Run this again tomorrow to carry on.`);
    return !stopped;
  };

  console.log(`${legs.length} legs; ${sentToday} requests sent today`);
  // An airport found silent sends its legs to the next nearest, which may be silent too.
  const silent = new Set(unknown);
  for (;;) {
    if (!(await ask(airportPairs(legs, silent)))) break;
    const before = silent.size;
    for (const iata of unknown) silent.add(iata);
    const quiet = quietEnds(legs, silent, answers);
    if (!(await ask(quiet.flatMap((q) => q.searches)))) break;
    for (const { key, searches } of quiet) if (searches.every((q) => answers.get(q.key)?.length === 0)) silent.add(key);
    if (silent.size === before) break;
  }
  console.log(`${total} requests sent.`);
  if (options.includes("--plan")) return;
  const pairs = airportPairs(legs, silent);

  const hotelCounts = new Map();
  for (const { place } of coveragePlaces) hotelCounts.set(place.id, (await getHotels(place)).length);
  const without = (list) => list.filter((p) => !hotelCounts.get(p.place.id)).toSorted((a, b) => b.hotels - a.hotels);
  const rows = audit({ legs, silent, answers, month, today, nearbyMonths, hotelsOf: (id) => hotelCounts.get(id) ?? 0 });
  const text = summary({ rows, month, today, pairs, answers, silent, places, noHotels: without(places), allNoHotels: without(coveragePlaces), allPlaces: coveragePlaces.length });
  await writeFile("reports/coverage.csv", csv(csvRows(rows, month, flightCity)));
  await writeFile("reports/coverage-summary.md", text);
  console.log("Saved in reports/: coverage.csv, coverage-summary.md");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
