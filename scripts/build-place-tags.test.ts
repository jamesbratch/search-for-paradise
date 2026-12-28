import { describe, expect, it } from "vitest";
import { readTags, TAG_COLUMNS } from "./build-place-tags.mjs";

const HEAD = ["id", "country", "place", ...TAG_COLUMNS, "note"].join(",");
const row = (id: string, yes: string[], note = "") => [id, "X", "Y", ...TAG_COLUMNS.map((c) => (yes.includes(c) ? "TRUE" : "FALSE")), note].join(",");

describe("the approved tag list", () => {
  it("becomes tags by id, without the notes", () => {
    const { tags, problems } = readTags(`\uFEFF${HEAD}\n${row("a", ["surf", "beaches"], "ours only")}\n${row("b", [])}\n`, new Set(["a", "b", "c"]), { c: ["hiking"] });
    expect(problems).toEqual([]);
    expect(tags).toEqual({ a: ["beaches", "surf"], b: [], c: ["hiking"] });
  });

  it("is refused for an unknown, repeated or missing place, or an odd value", () => {
    const { problems } = readTags(`${HEAD}\n${row("a", [])}\n${row("a", [])}\n${row("z", []).replace("FALSE", "maybe")}\n`, new Set(["a", "b"]), {});
    expect(problems).toHaveLength(4);
    expect(readTags("id,place\na,b\n", new Set(["a"]), {}).problems[0]).toContain("missing columns");
  });
});
