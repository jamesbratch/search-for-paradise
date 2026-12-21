import type { Place } from "../types";

/**
 * Names 12Go knows a place by when ours differ. Denpasar is "Bali" on 12Go. Gili
 * Islands is our area for all three islands; Gili Trawangan is the main port of call.
 */
export const NAME_CORRECTIONS: Record<string, string[]> = {
  Denpasar: ["Bali"],
  "Gili Islands": ["Gili Trawangan"],
};

/** The most names tried for one place. */
export const MAX_NAMES = 4;

/** "Koh Phi Phi" → "Koh-Phi-Phi", "Hội An" → "Hoi-An": the form the service takes. */
export const toSegment = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, (c) => (c === "đ" ? "d" : "D"))
    .replace(/['’]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** 12Go's own slug for a name, as in its links: "koh-phi-phi". */
export const toSlug = (name: string) => toSegment(name).toLowerCase();

/** "Koh Lanta" also as "Ko Lanta", and the other way round. */
function kohVariants(name: string): string[] {
  if (/^Koh /.test(name)) return [name, name.replace(/^Koh /, "Ko ")];
  if (/^Ko /.test(name)) return [name, name.replace(/^Ko /, "Koh ")];
  return [name];
}

/** "Krabi (Ao Nang)" → "Krabi (Ao Nang)", "Ao Nang", "Krabi". */
function bracketVariants(name: string): string[] {
  const match = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
  return match ? [name, match[2], match[1]] : [name];
}

/**
 * Names to try for a place, in order: its own name and spellings of it, known
 * corrections, then (for areas) the city it is in. As URL segments, no repeats.
 */
export function nameCandidates(place: Pick<Place, "name">, parent?: Pick<Place, "name">): string[] {
  const names = [place.name, ...(NAME_CORRECTIONS[place.name] ?? [])];
  if (parent) names.push(parent.name, ...(NAME_CORRECTIONS[parent.name] ?? []));
  const segments = names
    .flatMap(bracketVariants)
    .flatMap(kohVariants)
    .map(toSegment)
    .filter(Boolean);
  return [...new Set(segments)].slice(0, MAX_NAMES);
}
