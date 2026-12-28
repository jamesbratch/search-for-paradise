import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_FAILED_LOGINS } from "../src/lib/preview-lock.ts";
import { SITE_HOST } from "../src/lib/site-address.ts";
import config, { DATABASE, KEYS, LOCAL_DATABASE, OPTIONAL_SETTINGS, PASSWORD } from "../cloudflare.config.ts";

const workerFor = (mode: string) =>
  (config({ isPreview: false, mode }) as { worker: { env: Record<string, { type: string }> } & Record<string, unknown> }).worker;
const envFor = (mode: string) => workerFor(mode).env;

describe("cloudflare.config.ts", () => {
  it("knows every server key and setting in .env.example", () => {
    const names = [...readFileSync(".env.example", "utf8").matchAll(/^([A-Z0-9_]+)=/gm)]
      .map(([, name]) => name)
      .filter((name) => !name.startsWith("NEXT_PUBLIC_"));
    expect([...KEYS, ...OPTIONAL_SETTINGS, PASSWORD].sort()).toEqual(names.sort());
  });

  it("declares every key for dev:cloudflare: an undeclared one never reaches the Worker", () => {
    const env = envFor("development");
    for (const key of KEYS) expect(env[key], key).toEqual({ type: "secret" });
  });

  it("holds no keys in a build", () => {
    for (const key of [...KEYS, ...OPTIONAL_SETTINGS, PASSWORD]) expect(envFor("production")).not.toHaveProperty(key);
    const values = Object.values(envFor("production")).map((binding) => binding.type);
    expect(values.filter((type) => type === "secret" || type === "text")).toEqual([]);
  });

  it("keeps local runs away from the real accounts database", () => {
    expect(envFor("development").DB).toMatchObject({ type: "d1", id: LOCAL_DATABASE });
    expect(envFor("production").DB).toMatchObject({ type: "d1", ...DATABASE });
  });

  it("has the AI binding, and no Gemini key to declare", () => {
    expect(envFor("production").AI).toMatchObject({ type: "ai" });
    expect(KEYS).not.toContain("GEMINI_API_KEY");
  });

  it("limits wrong passwords as the lock does", () => {
    expect(envFor("production").LIMIT_LOGIN).toMatchObject({ simple: { limit: MAX_FAILED_LOGINS, period: 60 } });
  });

  it("runs the 12Go name and road lookups every 15 minutes", () => {
    expect(workerFor("production").triggers).toEqual([{ type: "scheduled", schedule: "*/15 * * * *" }]);
  });

  it("serves the site and www, which it sends to the site", () => {
    expect(workerFor("production").domains).toEqual([SITE_HOST, `www.${SITE_HOST}`]);
  });

  it("sends every request through the password, with no address per version", () => {
    const worker = workerFor("production");
    expect(worker.assets).toMatchObject({ runWorkerFirst: true });
    expect(worker).toMatchObject({ workersDev: true, previewUrls: false });
  });
});
