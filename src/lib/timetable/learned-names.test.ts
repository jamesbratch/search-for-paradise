import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getPlace } from "../place-index";
import { timetablePage } from "./fixtures/page";
import { mergeLearnedNames, readLearnedNames, saveLearnedName } from "./learned-names";
import { createNameStore, fileNames, type NameEntry } from "./name-store";
import { createTimetableService } from "./service";

const tempFile = () => path.join(mkdtempSync(path.join(tmpdir(), "learned-")), "12go-names-learned.json");
const nameOf = (id: string) => getPlace(id)?.name;
const silent = () => {};
const learned = (placeId: string, slug: string): NameEntry => ({
  placeId,
  timetableName: "Name",
  slug,
  verifiedAt: "2026-12-22",
  status: "ok",
  source: "runtime",
});

describe("data/12go-names-learned.json", () => {
  it("is valid and holds only confirmed slugs that pass the same checks", () => {
    const raw = JSON.parse(readFileSync(path.join(process.cwd(), "data", "12go-names-learned.json"), "utf8"));
    expect(readLearnedNames(nameOf)).toHaveLength(raw.length);
  });
});

describe("learned 12Go names", () => {
  it("keeps a slug learned from a leg's route link, and reads it back after a restart", async () => {
    const file = tempFile();
    const lombok = getPlace("agoda-16842")!;
    const gili = getPlace("area-gili-trawangan")!;
    const fetchFn = vi.fn(async () => new Response(timetablePage("lombok", "gili-trawangan")));
    // Gili Trawangan is in 12go-names.json now; leave it out so the leg has to learn it.
    const onFile = new Map([...fileNames].filter(([id]) => id !== "area-gili-trawangan"));
    const names = createNameStore({ entries: onFile, log: silent, persist: (e) => saveLearnedName(e, file) });
    const service = createTimetableService({ fetchFn: fetchFn as unknown as typeof fetch, log: silent, names });
    expect((await service.getTimetable(lombok, gili)).status).toBe("ok");

    const saved = JSON.parse(readFileSync(file, "utf8"));
    expect(saved).toEqual([
      expect.objectContaining({ placeId: "area-gili-trawangan", slug: "gili-trawangan", status: "ok", source: "runtime" }),
    ]);
    expect(saved[0].verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // A new server: the file is read at start and merged with 12go-names.json.
    const restarted = createNameStore({ entries: mergeLearnedNames(onFile, readLearnedNames(nameOf, file, silent)), log: silent });
    expect(restarted.slugOf("area-gili-trawangan")).toBe("gili-trawangan");
    expect(restarted.slugOf("agoda-16842")).toBe("lombok");
  });

  it("keeps a slug from a lookup that worked, but not a place 12Go doesn't know", async () => {
    const file = tempFile();
    const gili = getPlace("area-gili-air")!;
    const fetchFn = vi.fn(async () => new Response('<a href="https://12go.asia/en/travel/gili-air/bali">x</a>'));
    const names = createNameStore({ entries: new Map(), fetchFn: fetchFn as unknown as typeof fetch, log: silent, persist: (e) => saveLearnedName(e, file) });
    await names.ensure(gili);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([expect.objectContaining({ placeId: "area-gili-air", slug: "gili-air" })]);

    const meno = getPlace("area-gili-meno")!;
    fetchFn.mockImplementation(async () => new Response("Province 'gili-meno' not found", { status: 404 }));
    await names.ensure(meno);
    expect(JSON.parse(readFileSync(file, "utf8")).map((e: NameEntry) => e.placeId)).toEqual(["area-gili-air"]);
  });

  it("never saves a slug that isn't the place's own", async () => {
    const file = tempFile();
    const names = createNameStore({ entries: new Map(), log: silent, persist: (e) => saveLearnedName(e, file) });
    names.learn(getPlace("area-canggu")!, "Canggu", "bali");
    names.learn(getPlace("area-kuta-lombok")!, "Kuta", "kuta");
    expect(() => readFileSync(file)).toThrow();
  });

  it("drops entries that fail the checks when reading, and never overrides a reviewed entry", () => {
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify([
        learned("area-gili-trawangan", "gili-trawangan"),
        learned("area-kuta-lombok", "kuta"), // Bali's Kuta: not its own
        learned("nowhere", "nowhere"), // unknown place
        { ...learned("area-ubud", "ubud"), source: "timetable" }, // not from this file's writer
        learned("area-canggu", "canggu"), // its own name, but reviewed in 12go-names.json
      ]),
    );
    const read = readLearnedNames(nameOf, file, silent);
    expect(read.map((e) => e.placeId)).toEqual(["area-gili-trawangan", "area-canggu"]);
    const merged = mergeLearnedNames(fileNames, read);
    expect(merged.get("area-gili-trawangan")?.slug).toBe("gili-trawangan");
    expect(merged.get("area-canggu")).toMatchObject({ slug: null, source: "reviewed" });
  });

  it("starts empty without a file, and ignores a broken one", () => {
    const lines: string[] = [];
    expect(readLearnedNames(nameOf, tempFile(), (l) => lines.push(l))).toEqual([]);
    expect(lines).toEqual([]);
    const broken = tempFile();
    writeFileSync(broken, "{not json");
    expect(readLearnedNames(nameOf, broken, (l) => lines.push(l))).toEqual([]);
    expect(lines).toHaveLength(1);
  });

  it("replaces a place's entry rather than adding a second", () => {
    const file = tempFile();
    saveLearnedName(learned("area-gili-air", "gili-air"), file);
    saveLearnedName({ ...learned("area-gili-air", "gili-air"), verifiedAt: "2027-01-30" }, file);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([{ ...learned("area-gili-air", "gili-air"), verifiedAt: "2027-01-30" }]);
  });
});
