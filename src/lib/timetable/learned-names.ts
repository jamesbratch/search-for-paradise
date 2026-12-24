// SERVER ONLY. 12Go slugs the server confirmed while running (from a leg's route
// link or a lookup), kept in data/12go-names-learned.json so a restart keeps them.
// Read at start and merged with data/12go-names.json. Local runs only: on Cloudflare
// a Durable Object keeps them (worker/shared-state.ts).

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkLearnedNames } from "./learned-names-check";
import { nameEntriesSchema, type NameEntry } from "./name-store";

export { mergeLearnedNames } from "./learned-names-check";

export const LEARNED_NAMES_FILE = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "12go-names-learned.json");

/** The file's entries that pass checkLearnedNames. */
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
  return checkLearnedNames(raw, nameOf, log);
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
