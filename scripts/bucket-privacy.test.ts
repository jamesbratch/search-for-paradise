import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { customDomainsArgs, managedDomainArgs, publicAddressProblem } from "./bucket-privacy.mjs";

describe("publicAddressProblem", () => {
  it("passes only a bucket with r2.dev off and no custom domains", () => {
    expect(publicAddressProblem({ enabled: false }, { domains: [] })).toBeNull();
    expect(publicAddressProblem({ enabled: false }, [])).toBeNull();
  });

  it("stops when the bucket is public", () => {
    expect(publicAddressProblem({ enabled: true }, { domains: [] })).toMatch(/r2\.dev address is on/);
    // Even one that is switched off for now.
    expect(publicAddressProblem({ enabled: false }, { domains: [{ domain: "x.example", enabled: false }] })).toMatch(/custom domain/);
  });

  it("stops when either answer isn't understood", () => {
    for (const odd of [null, undefined, {}, [], "", { enabled: "false" }]) {
      expect(publicAddressProblem(odd, { domains: [] }), JSON.stringify(odd)).toMatch(/can't tell/);
    }
    for (const odd of [null, undefined, {}, "", { domains: null }]) {
      expect(publicAddressProblem({ enabled: false }, odd), JSON.stringify(odd)).toMatch(/can't tell/);
    }
  });
});

describe("the cf commands", () => {
  // --dry-run checks the arguments and prints the request without sending it.
  const request = (args: string[]) =>
    JSON.parse(execFileSync(process.execPath, ["node_modules/cf/bin/cf", ...args, "--dry-run"], { encoding: "utf8" }));

  it("are accepted by the installed cf, for the right bucket", () => {
    expect(request(managedDomainArgs("my-bucket"))).toMatchObject({ method: "GET", url: expect.stringMatching(/\/r2\/buckets\/my-bucket\/domains\/managed$/) });
    expect(request(customDomainsArgs("my-bucket"))).toMatchObject({ method: "GET", url: expect.stringMatching(/\/r2\/buckets\/my-bucket\/domains\/custom$/) });
  }, 30_000);
});
