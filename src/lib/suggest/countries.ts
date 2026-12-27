import { normalizeWords } from "../place-search";
import type { CountryCode } from "../types";

/** A search result that leads to AI suggestions rather than adding a stop. Safe for the browser. */
export type CountryEntry = { kind: "country"; countryCode: CountryCode; name: string };

const COUNTRIES: (CountryEntry & { aliases: string[] })[] = [
  ["TH", "Thailand", []],
  ["VN", "Vietnam", ["Viet Nam"]],
  ["KH", "Cambodia", []],
  ["LA", "Laos", ["Lao"]],
  ["MM", "Myanmar", ["Burma"]],
  ["MY", "Malaysia", []],
  ["SG", "Singapore", []],
  ["ID", "Indonesia", []],
  ["PH", "Philippines", ["Pilipinas"]],
  ["BN", "Brunei", ["Brunei Darussalam"]],
  ["TL", "Timor-Leste", ["East Timor"]],
].map(([countryCode, name, aliases]) => ({
  kind: "country" as const,
  countryCode: countryCode as CountryCode,
  name: name as string,
  aliases: aliases as string[],
}));

const compactName = (text: string) => normalizeWords(text).join("");

/** Typing this much of a country's name is enough; less would get in the way. */
const MIN_COUNTRY_QUERY = 3;

export const COUNTRY_CHOICES: { code: CountryCode; name: string }[] = COUNTRIES.map(({ countryCode, name }) => ({ code: countryCode, name }));

export const countryName = (code: CountryCode) =>
  COUNTRIES.find((c) => c.countryCode === code)!.name;

/** Countries named in full in a text, as whole words. */
export function countriesNamedIn(text: string): CountryCode[] {
  const said = ` ${normalizeWords(text).join(" ")} `;
  return COUNTRIES.filter(({ name, aliases }) =>
    [name, ...aliases].some((n) => said.includes(` ${normalizeWords(n).join(" ")} `)),
  ).map((c) => c.countryCode);
}

/** "Chiang Mai, Thailand" → "Chiang Mai"; "Thailand" → "". */
export const withoutCountry = (name: string): string =>
  name
    .split(/[,()]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part && !COUNTRIES.some((c) => [c.name, ...c.aliases].some((n) => compactName(n) === compactName(part.replace(/^the /i, "")))))
    .join(", ");

/** Countries whose name, or a word of it, starts with the query. */
export function searchCountries(query: string): CountryEntry[] {
  const compact = normalizeWords(query).join("");
  if (compact.length < MIN_COUNTRY_QUERY) return [];
  return COUNTRIES.filter(({ name, aliases }) =>
    [name, ...aliases].some((text) => {
      const words = normalizeWords(text);
      return words.some((_, i) => words.slice(i).join("").startsWith(compact));
    }),
  ).map(({ kind, countryCode, name }) => ({ kind, countryCode, name }));
}
