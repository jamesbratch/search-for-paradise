// Turns the Timetable Service's HTML into plain data. Nothing from 12Go's markup
// reaches our pages: only checked numbers, times, short text and checked links.

import { TWELVE_GO_AFFILIATE_ID } from "../legs";
import type { Range, Timetable, TimetableRoute, TimetableRow, TransportType } from "./types";

const ALLOWED_HOSTS = new Set(["12go.asia", "www.12go.asia", "12go.com", "www.12go.com"]);
const MAX_TEXT = 80;

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rarr: "→",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Text content only: tags dropped, entities decoded, control characters and extra spaces removed. */
export function plainText(html: string): string {
  const stripTags = (text: string) => text.replace(/<[^>]*>/g, " ");
  // Tags again after decoding: "&lt;b&gt;" must not come back as markup either.
  return stripTags(decodeEntities(stripTags(html)))
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Plain text of a field, or null when it is empty, too long or hides escaped markup. */
const shortText = (html: string) => {
  if (/[<>]/.test(decodeEntities(html.replace(/<[^>]*>/g, " ")))) return null;
  const text = plainText(html);
  return text.length > 0 && text.length <= MAX_TEXT ? text : null;
};

/**
 * A 12Go link we are willing to show: https on 12go.asia or 12go.com, with our
 * affiliate id (any other is replaced). Everything else is dropped.
 */
export function safeTwelveGoLink(href: string | null | undefined): string | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(decodeEntities(href.trim()));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) return null;
  if (url.username || url.password || url.port) return null;
  url.searchParams.set("z", TWELVE_GO_AFFILIATE_ID);
  url.hash = "";
  return url.toString();
}

const attr = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1] ?? null;

/** Every <a> in a fragment: its attributes and inner HTML. */
const anchors = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map(([, attrs, inner]) => ({
    href: attr(attrs, "href"),
    className: attr(attrs, "class") ?? "",
    inner,
  }));

/** The inner HTML of the first element with this class. */
function byClass(html: string, className: string): string | null {
  const re = new RegExp(
    `<(span|b|td|div)\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</\\1>`,
    "i",
  );
  return re.exec(html)?.[2] ?? null;
}

const PATH_TYPES: Record<string, TransportType> = {
  avia: "flight",
  ferry: "ferry",
  bus: "bus",
  van: "van",
  charter: "taxi",
  train: "train",
};

const TEXT_TYPES: Record<string, TransportType> = {
  flight: "flight",
  ferry: "ferry",
  bus: "bus",
  van: "van",
  taxi: "taxi",
  train: "train",
};

function transportType(href: string | null, text: string): TransportType {
  const segment = href ? /\/[a-z]{2}\/([a-z]+)\//.exec(href)?.[1] : undefined;
  if (segment && PATH_TYPES[segment]) return PATH_TYPES[segment];
  return TEXT_TYPES[text.split(" ")[0]?.toLowerCase() ?? ""] ?? "other";
}

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)`;
const PRICE = new RegExp(String.raw`^\$\s*${NUMBER}(?:\s*[–-]\s*${NUMBER})?$`);

/** "$ 13.14–56.95" → { min: 13.14, max: 56.95 }; anything else (other currencies) → null. */
export function parsePrice(text: string): Range | null {
  const match = PRICE.exec(text.trim());
  if (!match) return null;
  const min = Number(match[1].replace(/,/g, ""));
  const max = match[2] ? Number(match[2].replace(/,/g, "")) : min;
  return min > 0 && max >= min && max < 100_000 ? { min, max } : null;
}

/** "1h 10m", "4h", "50m", "1days 20m" → minutes. */
function parseDurationPart(text: string): number | null {
  const match = /^(?:(\d+)\s*days?)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?$/i.exec(text.trim());
  if (!match || !(match[1] || match[2] || match[3])) return null;
  const minutes = Number(match[1] ?? 0) * 1440 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return minutes > 0 && minutes < 14 * 1440 ? minutes : null;
}

/** "50m – 4h 15m" → { min: 50, max: 255 }; an open end ("8h –") gives one value. */
export function parseDuration(text: string): Range | null {
  const parts = text.split(/[–-]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;
  const values = parts.map(parseDurationPart);
  if (values.some((v) => v === null)) return null;
  const [min, max = min] = values as number[];
  return max >= min ? { min, max } : null;
}

function parseClasses(html: string): TimetableRow["classes"] {
  return [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
    .map(([, li]) => li)
    // Arrows marked one2go-left are return trips.
    .filter((li) => !/one2go-left/.test(li))
    .flatMap((li) => {
      const name = shortText(byClass(li, "one2go-class") ?? "");
      if (!name) return [];
      const departures = plainText(byClass(li, "one2go-departures") ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
        .slice(0, 100);
      return [{ name, departures }];
    })
    .slice(0, 30);
}

function parseRoute(html: string): TimetableRoute | null {
  const header = byClass(html, "one2go-route-header") ?? "";
  const headerLinks = anchors(header);
  const name = shortText(headerLinks.find((a) => !/one2go-buy-button/.test(a.className))?.inner ?? "");
  const buy = headerLinks.find((a) => /one2go-buy-button/.test(a.className));
  if (!name) return null;

  const rows = html
    .split(/<td\b[^>]*class="[^"]*\bone2go-route-name\b[^"]*"[^>]*>/i)
    .slice(1)
    .flatMap((chunk): TimetableRow[] => {
      const link = anchors(chunk)[0];
      if (!link) return [];
      return [
        {
          type: transportType(link.href, plainText(link.inner)),
          priceUsd: parsePrice(plainText(byClass(chunk, "one2go-route-price") ?? "")),
          durationMinutes: parseDuration(plainText(byClass(chunk, "one2go-route-duration") ?? "")),
          classes: parseClasses(chunk),
        },
      ];
    })
    .slice(0, 12);

  return rows.length ? { name, link: safeTwelveGoLink(buy?.href), rows } : null;
}

/** The route path of a "/en/travel/{from}/{to}" link, e.g. "bali/gili-trawangan". */
const routePath = (link: string | null) =>
  link ? (/\/travel\/([a-z0-9-]+\/[a-z0-9-]+)/.exec(new URL(link).pathname)?.[1] ?? null) : null;

/**
 * The routes in a Timetable Service page, or null when nothing could be read. With
 * `wanted`, the first route between the wanted places goes first, and a page without
 * such a route gives null: 12Go sometimes answers with a nearby route instead (Hue →
 * Hoi An gave Hue → Da Nang), which must not stand in for the leg. A route's slug is
 * wanted when it is in the list or passes the test (e.g. a spelling of the place's
 * name: "koh-phangan" for Koh Pha-ngan). Every route is checked, then five are kept.
 */
export function parseTimetable(
  html: string,
  wanted?: {
    fromSlugs: string[];
    toSlugs: string[];
    fromMatches?: (slug: string) => boolean;
    toMatches?: (slug: string) => boolean;
  },
): Timetable | null {
  const body = html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "");
  const routes = body
    .split(/<div\b[^>]*class="[^"]*\bone2go-route-container\b[^"]*"[^>]*>/i)
    .slice(1, 400)
    .map(parseRoute)
    .filter((r): r is TimetableRoute => r !== null);
  if (routes.length === 0) return null;
  if (wanted) {
    const index = routes.findIndex((r) => {
      const [from, to] = routePath(r.link)?.split("/") ?? [];
      if (!from || !to) return false;
      const fromOk = wanted.fromSlugs.includes(from) || (wanted.fromMatches?.(from) ?? false);
      const toOk = wanted.toSlugs.includes(to) || (wanted.toMatches?.(to) ?? false);
      return fromOk && toOk;
    });
    if (index === -1) return null;
    if (index > 0) routes.unshift(...routes.splice(index, 1));
  }
  return { routes: routes.slice(0, 5) };
}
