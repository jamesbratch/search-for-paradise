// SERVER ONLY. Checks on learned 12Go names; no file access, so Cloudflare can use it.

import { nameEntriesSchema, type NameEntry } from "./name-store";
import { isOwnSlug } from "./names.mjs";

/**
 * The entries that still pass the same checks as when they were learned: a confirmed
 * slug that is the place's own. Anything else is dropped, never trusted.
 */
export function checkLearnedNames(
  raw: unknown,
  nameOf: (placeId: string) => string | undefined,
  log: (line: string) => void = (line) => console.warn(line),
): NameEntry[] {
  const parsed = nameEntriesSchema.safeParse(raw);
  if (!parsed.success) {
    log("[12go-names] learned names file is not valid: ignored");
    return [];
  }
  return parsed.data.filter((entry) => {
    const name = nameOf(entry.placeId);
    return entry.status === "ok" && entry.source === "runtime" && entry.slug !== null && name !== undefined && isOwnSlug(name, entry.slug);
  });
}

/**
 * The file's names with the learned ones on top. A hand-reviewed entry always wins:
 * nothing learned can bring back a slug that was taken away on purpose.
 */
export function mergeLearnedNames(
  fileNames: ReadonlyMap<string, NameEntry>,
  learned: NameEntry[],
): Map<string, NameEntry> {
  const merged = new Map(fileNames);
  for (const entry of learned) {
    if (fileNames.get(entry.placeId)?.source === "reviewed") continue;
    merged.set(entry.placeId, entry);
  }
  return merged;
}
