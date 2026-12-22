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
  // Not yet confirmed: 12Go was too slow to answer for these (a wrong name gets
  // "not found" at once). They are only names to try; a link needs a lookup that worked.
  "Koh Pha-ngan": ["Koh Phangan"],
  "Hua Hin / Cha-am": ["Hua Hin"],
  Haiphong: ["Hai Phong"],
};

/**
 * Names whose brackets only say which one is meant: the bare name is another place
 * ("Kuta" is Bali's Kuta) and the bracket is the island or municipality around it.
 * Neither is ever tried or accepted for them, only the full name and its corrections.
 * @type {Set<string>}
 */
export const QUALIFIED_NAMES = new Set(["Kuta (Lombok)", "Long Beach (San Vicente)"]);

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
 * "Krabi (Ao Nang)" → "Krabi".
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
 * Letters and digits only, no accents, "Koh" as "Ko": "Hạ Long" → "halong".
 * @param {string} text
 */
const squash = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/^koh?(?=[^a-z])/, "ko")
    .replace(/[^a-z0-9]/g, "");

/**
 * True if a 12Go slug stands for the place itself: its name or a spelling of it
 * ("Phu Quoc Island" → phu-quoc, "Dalat" → da-lat, "Krabi (Ao Nang)" → ao-nang), or
 * an approved exception. False for a parent region or another place
 * (Canggu → bali, Palawan → puerto-princesa, Jakarta → tangerang).
 * @param {string} name our place's name
 * @param {string} slug
 */
export function isOwnSlug(name, slug) {
  if (APPROVED_SLUGS[name] === slug) return true;
  const bracket = QUALIFIED_NAMES.has(name) ? undefined : /\(([^)]+)\)/.exec(name)?.[1];
  const spellings = [
    name,
    ...(bracket ? [bracket] : []),
    ...shorter(name),
    ...kohVariant(name),
    ...(NAME_CORRECTIONS[name] ?? []),
  ];
  const wanted = squash(slug.replaceAll("-", " "));
  return spellings.some((spelling) => squash(spelling) === wanted);
}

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
    let response;
    let text;
    try {
      ({ response, text } = await fetchTextWithin(
        fetchFn,
        placeTimetableUrl(countryCode, name),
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
    if (response.status === 404 && /not found/i.test(text)) continue;
    if (!response.ok || response.status !== 200) {
      return { status: "error", reason: "http", httpStatus: response.status };
    }
    const slug = slugFromPlacePage(text);
    // A known place with no routes, or routes only from another place, is no use
    // for links: try the next name.
    if (slug && isOwnSlug(placeName, slug)) return { status: "ok", timetableName: name, slug };
  }
  return { status: "not_found" };
}
