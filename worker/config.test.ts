import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config, { KEYS, OPTIONAL_SETTINGS } from "../cloudflare.config.ts";

const envFor = (mode: string) => {
  const { worker } = config({ isPreview: false, mode }) as { worker: { env: Record<string, { type: string }> } };
  return worker.env;
};

describe("cloudflare.config.ts", () => {
  it("knows every server key and setting in .env.example", () => {
    const names = [...readFileSync(".env.example", "utf8").matchAll(/^([A-Z0-9_]+)=/gm)]
      .map(([, name]) => name)
      .filter((name) => !name.startsWith("NEXT_PUBLIC_"));
    expect([...KEYS, ...OPTIONAL_SETTINGS].sort()).toEqual(names.sort());
  });

  it("declares every key for dev:cloudflare: an undeclared one never reaches the Worker", () => {
    const env = envFor("development");
    for (const key of KEYS) expect(env[key], key).toEqual({ type: "secret" });
  });

  it("holds no keys in a build", () => {
    for (const key of [...KEYS, ...OPTIONAL_SETTINGS]) expect(envFor("production")).not.toHaveProperty(key);
  });
});
