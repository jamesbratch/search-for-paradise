// 12Go's names for our places, worked out with the official Timetable Service only.
// Plain JavaScript so both the app and scripts/build-12go-names.mjs can use it.

export const TWELVE_GO_AFFILIATE_ID = "17995494";

/** The most names tried for one place. */
export const MAX_CANDIDATES = 3;

/** The all-routes-from-a-place page can take over 90 s on 12Go's side. */
export const PLACE_LOOKUP_TIMEOUT_MS = 150_000;

/**
 * Other spellings 12Go may know a place by. Each must be the same place: a slug is
 * only ever the place itself or a spelling of it, never a parent island, region,
 * province or another place (so Denpasar is not "Bali", Gili Islands not "Gili
 * Trawangan"). "Krabi (Ao Nang)" is the town of Ao Nang.
 * @type {Record<string, string[]>}
 */
export const NAME_CORRECTIONS = {
  "Krabi (Ao Nang)": ["Ao Nang"],
  // 12Go's route links say koh-phangan (Koh Lanta's page of routes, Dec 2026); 12Go
  // does not know "Koh Pha-ngan" ("Destination 'koh pha ngan' not found").
  "Koh Pha-ngan": ["Koh Phangan"],
  // Not yet confirmed: only names to try; a link needs a lookup or route link that
  // confirmed it.
  "Hua Hin / Cha-am": ["Hua Hin"],
  Haiphong: ["Hai Phong"],
  // The bay is the destination itself: hanoi/halong-bay in 12Go's route links, Dec 2026.
  "Hạ Long": ["Halong Bay"],
};

/**
 * Names whose brackets only say which one is meant: the bare name is another place
 * ("Kuta" is Bali's Kuta) and the bracket is the island or municipality around it.
 * Neither is ever tried or accepted for them, only the full name and its corrections.
 * @type {Set<string>}
 */
export const QUALIFIED_NAMES = new Set(["Kuta (Lombok)", "Long Beach (San Vicente)", "Krabi (Ao Nang)"]);

/**
 * Places whose 12Go name and slug we already knew from 12Go's own links before the
 * resolver existed. The build script starts from these.
 */
export const SEEDS = [
  ["phuket", "Phuket", "phuket"],
  ["koh-phi-phi", "Koh-Phi-Phi", "koh-phi-phi"],
  ["agoda-9395", "Bangkok", "bangkok"],
  ["agoda-7401", "Chiang-Mai", "chiang-mai"],
  ["agoda-2758", "Hanoi", "hanoi"],
  ["agoda-3738", "Hue", "hue"],
  ["agoda-1622", "Manila", "manila"],
  ["area-el-nido", "El-Nido", "el-nido"],
  ["agoda-17193", "Bali", "bali"],
  ["koh-lipe", "Koh-Lipe", "koh-lipe"],
  ["koh-lanta", "Koh-Lanta", "koh-lanta"],
  ["krabi-ao-nang", "Ao-Nang", "ao-nang"],
].map(([placeId, timetableName, slug]) => ({ placeId, timetableName, slug }));

/**
 * "Koh Phi Phi" → "Koh-Phi-Phi", "Hội An" → "Hoi-An": the form the service takes.
 * @param {string} name
 */
export const toSegment = (name) =>
  name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, (c) => (c === "đ" ? "d" : "D"))
    .replace(/['’]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * 12Go's slug form of a name: "koh-phi-phi".
 * @param {string} name
 */
export const toSlug = (name) => toSegment(name).toLowerCase();

/**
 * "Koh Lanta" also as "Ko Lanta", and the other way round.
 * @param {string} name
 */
function kohVariant(name) {
  if (/^Koh /.test(name)) return [name.replace(/^Koh /, "Ko ")];
  if (/^Ko /.test(name)) return [name.replace(/^Ko /, "Koh ")];
  return [];
}

/**
 * "Siargao Island" → "Siargao", "Ho Chi Minh City" → "Ho Chi Minh",
 * "Mae Sai (Chiang Rai)" → "Mae Sai". Never for qualified names ("Kuta (Lombok)").
 * @param {string} name
 */
function shorter(name) {
  if (QUALIFIED_NAMES.has(name)) return [];
  const bare = name
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+(Island|Islands|City|Province)$/i, "")
    .trim();
  return bare && bare !== name ? [bare] : [];
}

/**
 * Names to try for a place, best first, as URL segments, at most three: its own
 * name, known spellings, the other Ko/Koh spelling, and the name without "Island",
 * "City" or "Province". Never the city or island an area is in.
 * @param {{ name: string }} place
 * @returns {string[]}
 */
export function nameCandidates(place) {
  const { name } = place;
  const names = [name, ...(NAME_CORRECTIONS[name] ?? []), ...kohVariant(name), ...shorter(name)];
  return [...new Set(names.map(toSegment).filter(Boolean))].slice(0, MAX_CANDIDATES);
}

/**
 * Slugs approved by hand although they are not a spelling of the place's name: the
 * traveller's actual base (Cameron Highlands → Tanah Rata, Phan Thiet → Mui Ne).
 * @type {Record<string, string>}
 */
export const APPROVED_SLUGS = {
  "Cameron Highlands": "tanah-rata",
  "Phan Thiet": "mui-ne",
};

/**
 * A name or slug reduced to what identifies the place: letters and digits only, no
 * accents, brackets, hyphens or spaces, no leading "Ko"/"Koh" and no word "Island".
 * "Koh Pha-ngan", "Ko Phangan" and "koh-phangan" → "phangan"; "Hạ Long" → "halong";
 * "Siargao Island" → "siargao"; "Kuta (Lombok)" → "kutalombok".
 * @param {string} text
 */
export const placeKey = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^koh? (?=\S)/, "")
    .replace(/\bisland\b/g, " ")
    .replace(/[^a-z0-9]/g, "");

/**
 * True if two spellings name the same place, by placeKey: "Koh Phangan" and
 * "koh pha ngan", "Siargao" and "Siargao Island".
 * @param {string} a
 * @param {string} b
 */
export const sameName = (a, b) => placeKey(a) !== "" && placeKey(a) === placeKey(b);

/**
 * How a 12Go slug spells the place: 0 for its own full name (or an approved
 * exception), a higher number for a weaker spelling (the bracket, the name without
 * "Island" or its bracket, the other Ko/Koh, a known correction), -1 if it is not the
 * place at all.
 * @param {string} name our place's name
 * @param {string} slug
 */
export function ownSlugRank(name, slug) {
  if (APPROVED_SLUGS[name] === slug) return 0;
  // Never the bracket alone: in our names it is almost always the province ("Khao Sok
  // (Suratthani)", "Koh Jum / Koh Pu (Krabi)"); "Krabi (Ao Nang)" has its correction.
  const spellings = [name, ...(NAME_CORRECTIONS[name] ?? []), ...kohVariant(name), ...shorter(name)];
  return spellings.findIndex((spelling) => sameName(spelling, slug));
}

/**
 * True if a 12Go slug stands for the place itself: its name or a spelling of it
 * ("Phu Quoc Island" → phu-quoc, "Dalat" → da-lat, "Krabi (Ao Nang)" → ao-nang), or
 * an approved exception. False for a parent region or another place
 * (Canggu → bali, Palawan → puerto-princesa, Jakarta → tangerang).
 * @param {string} name our place's name
 * @param {string} slug
 */
export const isOwnSlug = (name, slug) => ownSlugRank(name, slug) >= 0;

/**
 * The Timetable Service's page of all routes from one place.
 * @param {string} countryCode
 * @param {string} name
 */
export const placeTimetableUrl = (countryCode, name) =>
  `https://12go.asia/en/timetable/${countryCode}/${encodeURIComponent(name)}` +
  `?embedded&css=yes&z=${TWELVE_GO_AFFILIATE_ID}&lang=en&currency=USD`;

/**
 * 12Go's own slug for the place a page of routes starts from: the most common
 * "{from}" in its links (https://12go.asia/en/{type}/{from}/{to}). Null if none.
 * @param {string} html
 */
export function slugFromPlacePage(html) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  const links = html.matchAll(
    /href="https:\/\/(?:www\.)?12go\.(?:asia|com)\/[a-z]{2}\/[a-z]+\/([a-z0-9]+(?:-[a-z0-9]+)*)\/[a-z0-9-]+/g,
  );
  for (const [, slug] of links) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  let best = null;
  let bestCount = 0;
  for (const [slug, count] of counts) {
    if (count > bestCount) [best, bestCount] = [slug, count];
  }
  return best;
}

/**
 * Fetches a page and reads it in full within `timeoutMs`, or throws an error named
 * "TimeoutError". The deadline covers the body too, and holds its own timer:
 * `AbortSignal.timeout` alone once left a request to 12Go hanging for over an hour.
 * @param {typeof fetch} fetchFn
 * @param {string} url
 * @param {RequestInit} init
 * @param {number} timeoutMs
 * @returns {Promise<{ response: Response; text: string }>}
 */
export async function fetchTextWithin(fetchFn, url, init, timeoutMs) {
  const controller = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`No answer within ${timeoutMs} ms`);
      error.name = "TimeoutError";
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  const work = (async () => {
    const response = await fetchFn(url, { ...init, signal: controller.signal });
    return { response, text: await response.text() };
  })();
  // Stop an abandoned request's late failure from going unhandled.
  work.catch(() => {});
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @typedef {{ status: "ok"; timetableName: string; slug: string }
 *   | { status: "not_found" }
 *   | { status: "error"; reason: "timeout" | "http" | "network"; httpStatus: number | null; detail?: string }
 *   | { status: "blocked"; reason: string }} LookupResult
 */

/**
 * A short code for a network failure, e.g. "ECONNRESET" (from fetch's `cause`).
 * @param {unknown} error
 */
function networkDetail(error) {
  const cause = error instanceof Error ? /** @type {{ code?: unknown }} */ (error.cause ?? {}) : {};
  if (typeof cause.code === "string") return cause.code.slice(0, 40);
  return error instanceof Error ? error.name.slice(0, 40) : "unknown";
}

/**
 * @typedef {{ status: "ok"; html: string }
 *   | { status: "not_found"; name: string | null; end: "from" | "to" | null }
 *   | { status: "error"; reason: "timeout" | "http" | "network"; httpStatus: number | null; detail?: string }
 *   | { status: "blocked"; reason: string }} PageResult
 */

/** A single route's timetable (small: 12Go answers in seconds). */
export const ROUTE_LOOKUP_TIMEOUT_MS = 60_000;

/**
 * The Timetable Service's page for one route.
 * @param {string} countryCode
 * @param {string} from
 * @param {string} to
 */
export const routeTimetableUrl = (countryCode, from, to) =>
  `https://12go.asia/en/timetable/${countryCode}/${encodeURIComponent(from)}/${encodeURIComponent(to)}` +
  `?embedded&css=yes&z=${TWELVE_GO_AFFILIATE_ID}&lang=en&currency=USD`;

/**
 * The name in 12Go's 404 and which end it is: "Destination 'koh pha ngan' not found"
 * → the "to" end; "Origin '…'" → "from"; "Province '…'" → either.
 * @param {string} text
 * @returns {{ name: string | null; end: "from" | "to" | null }}
 */
export function notFound(text) {
  const match = /(?:\b(origin|destination|province)\s+)?'([^']{1,80})' not found/i.exec(text);
  if (!match) return { name: null, end: null };
  const word = match[1]?.toLowerCase();
  return { name: match[2], end: word === "origin" ? "from" : word === "destination" ? "to" : null };
}

/**
 * "Koh-Pha-ngan", "koh pha ngan" → "kohphangan": how 12Go's 404 names are compared.
 * @param {string} name
 */
export const looseName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * One request to the Timetable Service. Anything that looks like a block (403, 429, a
 * WAF action, a captcha) comes back as "blocked", for the caller to stop at; a 404
 * "… not found" says which name 12Go did not know.
 * @param {string} url
 * @param {typeof fetch} fetchFn
 * @param {number} timeoutMs
 * @returns {Promise<PageResult>}
 */
export async function fetchTimetablePage(url, fetchFn, timeoutMs) {
  let response;
  let text;
  try {
    ({ response, text } = await fetchTextWithin(
      fetchFn,
      url,
      { headers: { Accept: "text/html", "Accept-Language": "en" }, cache: "no-store" },
      timeoutMs,
    ));
  } catch (error) {
    const kind = error instanceof Error ? error.name : "";
    if (kind === "TimeoutError" || kind === "AbortError") {
      return { status: "error", reason: "timeout", httpStatus: null };
    }
    return { status: "error", reason: "network", httpStatus: null, detail: networkDetail(error) };
  }
  const challenge = response.headers.get("x-amzn-waf-action");
  if (response.status === 403 || response.status === 429 || challenge || /captcha/i.test(text)) {
    return { status: "blocked", reason: `HTTP ${response.status}${challenge ? `, waf ${challenge}` : ""}` };
  }
  if (response.status === 404 && /not found/i.test(text)) return { status: "not_found", ...notFound(text) };
  if (!response.ok || response.status !== 200) {
    return { status: "error", reason: "http", httpStatus: response.status };
  }
  return { status: "ok", html: text };
}

/**
 * One request for the Timetable Service's page of all routes from a place.
 * @param {object} options
 * @param {string} options.countryCode
 * @param {string} options.name the Timetable Service name, e.g. "Koh-Samui"
 * @param {typeof fetch} [options.fetchFn]
 * @param {number} [options.timeoutMs]
 */
export const fetchPlacePage = ({ countryCode, name, fetchFn = fetch, timeoutMs = PLACE_LOOKUP_TIMEOUT_MS }) =>
  fetchTimetablePage(placeTimetableUrl(countryCode, name), fetchFn, timeoutMs);

/** The most neighbours a pair lookup asks from. */
export const MAX_NEIGHBOURS = 3;
/** The most requests a pair lookup makes for one place. */
export const MAX_PAIR_REQUESTS = 6;

/**
 * @typedef {{ status: "ok"; timetableName: string; slug: string; via: string }
 *   | { status: "not_found" }
 *   | { status: "no_route" }
 *   | { status: "error"; reason: "timeout" | "http" | "network"; httpStatus: number | null; detail?: string }
 *   | { status: "blocked"; reason: string }} PairResult
 */

/**
 * Works out a place's 12Go name and slug from single-route timetables (small pages,
 * quick to answer), instead of the place's own page of all routes (which 12Go often
 * cannot serve for big places): from each of the nearest places that already have a
 * confirmed slug, to each of the place's candidate names. The slug is taken only
 * from a route link that starts at the neighbour and whose destination is the place's
 * own name or a spelling of it (isOwnSlug).
 *
 * A 404 naming the candidate moves on to the next name; one naming the neighbour skips
 * that neighbour. "not_found": 12Go knows none of the names. "no_route": it knows a
 * name, but no neighbour has a route there (nothing is stored; the place stays to try).
 * @param {object} options
 * @param {{ name: string }} options.place
 * @param {{ id: string; countryCode: string; timetableName: string; slug: string }[]} options.neighbours nearest first
 * @param {string[]} options.candidates from nameCandidates
 * @param {typeof fetch} [options.fetchFn]
 * @param {number} [options.timeoutMs]
 * @param {() => Promise<void>} [options.beforeRequest] e.g. a pause between requests
 * @param {number} [options.maxNeighbours]
 * @param {number} [options.maxRequests]
 * @returns {Promise<PairResult>}
 */
export async function lookUpByPair({
  place,
  neighbours,
  candidates,
  fetchFn = fetch,
  timeoutMs = ROUTE_LOOKUP_TIMEOUT_MS,
  beforeRequest = async () => {},
  maxNeighbours = MAX_NEIGHBOURS,
  maxRequests = MAX_PAIR_REQUESTS,
}) {
  const near = neighbours.slice(0, maxNeighbours);
  const brokenNeighbour = new Set();
  let requests = 0;
  let unknownNames = 0;
  const names = candidates.slice(0, MAX_CANDIDATES);
  for (const name of names) {
    let nameKnown = false;
    for (const neighbour of near) {
      if (brokenNeighbour.has(neighbour.id)) continue;
      if (requests === maxRequests) return { status: "no_route" };
      await beforeRequest();
      requests++;
      const page = await fetchTimetablePage(
        routeTimetableUrl(neighbour.countryCode, neighbour.timetableName, name),
        fetchFn,
        timeoutMs,
      );
      if (page.status === "blocked" || page.status === "error") return page;
      if (page.status === "not_found") {
        const said = page.name === null ? null : looseName(page.name);
        if (page.end !== "from" && said === looseName(name)) {
          unknownNames++;
          break; // 12Go does not know this name: the next one
        }
        if (page.end !== "to" && said === looseName(neighbour.timetableName)) {
          brokenNeighbour.add(neighbour.id);
          continue;
        }
        continue; // not understood: no route from this neighbour, by that name
      }
      nameKnown = true;
      const route = routeDestinations(page.html).find(
        (r) => r.from === neighbour.slug && isOwnSlug(place.name, r.slug),
      );
      if (route) return { status: "ok", timetableName: name, slug: route.slug, via: neighbour.id };
    }
    // 12Go knows the name but no neighbour goes there: other spellings won't help.
    if (nameKnown) return { status: "no_route" };
  }
  return unknownNames === names.length && names.length > 0 ? { status: "not_found" } : { status: "no_route" };
}

/**
 * Works out 12Go's name and slug for a place by asking the Timetable Service for all
 * routes from each candidate name in turn. "Province 'x' not found" moves on to the
 * next name; a page of routes gives the name and, from its links, the slug, which
 * must be the place's own (see isOwnSlug): a page whose routes start from somewhere
 * else (Jakarta's from Tangerang) moves on too. Stops at once on anything that looks
 * like a block (403, 429, a bot check).
 * @param {object} options
 * @param {string} options.countryCode
 * @param {string} options.placeName our name for the place
 * @param {string[]} options.candidates from nameCandidates
 * @param {typeof fetch} [options.fetchFn]
 * @param {number} [options.timeoutMs]
 * @param {() => Promise<void>} [options.beforeRequest] e.g. a pause between requests
 * @returns {Promise<LookupResult>}
 */
export async function lookUpPlace({
  countryCode,
  placeName,
  candidates,
  fetchFn = fetch,
  timeoutMs = PLACE_LOOKUP_TIMEOUT_MS,
  beforeRequest = async () => {},
}) {
  for (const name of candidates.slice(0, MAX_CANDIDATES)) {
    await beforeRequest();
    const page = await fetchPlacePage({ countryCode, name, fetchFn, timeoutMs });
    if (page.status === "not_found") continue;
    if (page.status !== "ok") return page;
    const slug = slugFromPlacePage(page.html);
    // A known place with no routes, or routes only from another place, is no use
    // for links: try the next name.
    if (slug && isOwnSlug(placeName, slug)) return { status: "ok", timetableName: name, slug };
  }
  return { status: "not_found" };
}

/** The hubs harvested first, in this order (see scripts/build-12go-names.mjs --harvest). */
export const HARVEST_HUBS = [
  "Bangkok", "Phuket", "Krabi (Ao Nang)", "Koh Samui", "Surat Thani", "Chiang Mai", "Hanoi",
  "Ho Chi Minh City", "Da Nang", "Bali", "Lombok", "Manila", "Cebu City", "Puerto Princesa",
  "El Nido", "Coron", "Kuala Lumpur", "Penang", "Singapore", "Phnom Penh", "Siem Reap",
];

/** @type {Record<string, string>} */
const ENTITY = { amp: "&", quot: '"', apos: "'", "#39": "'", nbsp: " ", ndash: "–" };

/**
 * The routes on a page of all routes from a place, from each route's header link
 * (https://12go.asia/en/travel/{from}/{to}, text "From - To"): 12Go's slugs and its
 * name for the destination, once per route.
 * @param {string} html
 * @returns {{ from: string; slug: string; name: string }[]}
 */
export function routeDestinations(html) {
  /** @type {Map<string, { from: string; slug: string; name: string }>} */
  const found = new Map();
  const links = html.matchAll(
    /<a\b[^>]*href="https:\/\/(?:www\.)?12go\.(?:asia|com)\/[a-z]{2}\/travel\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\?[^"]*)?"[^>]*>([^<]{1,160})<\/a>/g,
  );
  for (const [, from, slug, rawText] of links) {
    const text = rawText.replace(/&(#39|[a-z]+);/gi, (m, code) => ENTITY[code.toLowerCase()] ?? m).trim();
    const dash = text.indexOf(" - ");
    if (dash === -1 || found.has(`${from}/${slug}`)) continue;
    const name = text.slice(dash + 3).trim();
    if (name) found.set(`${from}/${slug}`, { from, slug, name });
  }
  return [...found.values()];
}

/**
 * What a hub's page of routes teaches: for each destination, our places whose own
 * name (or a known spelling) the route's slug is, by isOwnSlug. A slug that fits two
 * places of the same name is skipped: we can't tell them apart.
 * @param {object} options
 * @param {{ slug: string }} options.hub the hub's confirmed slug
 * @param {string} options.html its page of routes
 * @param {{ id: string; name: string }[]} options.places every place
 * @returns {{ pageIsHub: boolean; routes: number; matches: { placeId: string; slug: string; timetableName: string }[]; ambiguous: string[] }}
 */
export function harvestMatches({ hub, html, places }) {
  const pageIsHub = slugFromPlacePage(html) === hub.slug;
  if (!pageIsHub) return { pageIsHub, routes: 0, matches: [], ambiguous: [] };
  const destinations = routeDestinations(html).filter((d) => d.from === hub.slug);
  /** @type {Map<string, { placeId: string; slug: string; timetableName: string; rank: number }>} */
  const best = new Map();
  const ambiguous = [];
  for (const destination of destinations) {
    let fits = places
      .map((place) => ({ place, rank: ownSlugRank(place.name, destination.slug) }))
      .filter((fit) => fit.rank >= 0);
    // A place named exactly this wins over places that only match by their bracket or
    // a shortened name ("Koh Jum / Koh Pu (Krabi)" is not Krabi).
    if (fits.some((fit) => fit.rank === 0)) fits = fits.filter((fit) => fit.rank === 0);
    const keys = fits.map((fit) => placeKey(fit.place.name));
    if (new Set(keys).size < keys.length) {
      ambiguous.push(destination.slug);
      continue;
    }
    const timetableName = toSegment(destination.name);
    if (!timetableName) continue;
    for (const { place, rank } of fits) {
      const current = best.get(place.id);
      // One slug per place: its best spelling (Krabi (Ao Nang) → ao-nang, not krabi).
      if (!current || rank < current.rank) best.set(place.id, { placeId: place.id, slug: destination.slug, timetableName, rank });
    }
  }
  const matches = [...best.values()].map(({ placeId, slug, timetableName }) => ({ placeId, slug, timetableName }));
  return { pageIsHub, routes: destinations.length, matches, ambiguous };
}
