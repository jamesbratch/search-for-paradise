// SERVER ONLY. 12Go slugs the server confirmed while running (from a leg's route
// link or a lookup), kept in data/12go-names-learned.json so a restart keeps them.
// Read at start and merged with data/12go-names.json. A local file only: production
// needs durable storage for this (Task 8).

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nameEntriesSchema, type NameEntry } from "./name-store";
import { isOwnSlug } from "./names.mjs";

export const LEARNED_NAMES_FILE = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "12go-names-learned.json");

/**
 * The file's entries that still pass the same checks as when they were learned: a
 * confirmed slug that is the place's own. Anything else is dropped, never trusted.
 */
export function readLearnedNames(
  nameOf: (placeId: string) => string | undefined,
  file = LEARNED_NAMES_FILE,
  log: (line: string) => void = (line) => console.warn(line),
): NameEntry[] {
  let raw: unknown;
  try {
    // Runtime data, not part of the build: nothing for the bundler to trace.
    raw = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`[12go-names] learned names unreadable: ${(error as Error).name}`);
    return [];
  }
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

/** Adds or replaces a place's entry in the file, writing a whole new file each time. */
export function saveLearnedName(entry: NameEntry, file = LEARNED_NAMES_FILE) {
  let current: NameEntry[] = [];
  try {
    const parsed = nameEntriesSchema.safeParse(JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8")));
    if (parsed.success) current = parsed.data;
  } catch {
    // No file yet: start one.
  }
  const next = [...current.filter((e) => e.placeId !== entry.placeId), entry].sort((a, b) =>
    a.placeId.localeCompare(b.placeId),
  );
  mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(/* turbopackIgnore: true */ temp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(/* turbopackIgnore: true */ temp, /* turbopackIgnore: true */ file);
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
