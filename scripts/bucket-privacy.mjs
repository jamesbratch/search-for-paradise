// Whether the hotel bucket has a public address, for scripts/cf-setup.mjs. Agoda's licence
// needs it to be private, so an answer that isn't understood counts as a problem.

/** `cf` arguments. The two commands take the bucket's name differently (see their --help). */
export const managedDomainArgs = (bucket) => ["r2", "buckets", "domains", "managed", "get", bucket];
export const customDomainsArgs = (bucket) => ["r2", "buckets", "domains", "custom", "list", "--bucket-name", bucket];

/** Null when both answers clearly say private; otherwise why not. */
export function publicAddressProblem(managed, custom) {
  if (managed?.enabled === true) return "the bucket's public r2.dev address is on. Turn it off in the dashboard, then run this again.";
  if (managed?.enabled !== false) return "can't tell whether the bucket's r2.dev address is off, so nothing was uploaded.";
  const domains = Array.isArray(custom) ? custom : custom?.domains;
  if (!Array.isArray(domains)) return "can't tell whether the bucket has a custom domain, so nothing was uploaded.";
  if (domains.length) return "the bucket has a custom domain. Remove it in the dashboard, then run this again.";
  return null;
}
