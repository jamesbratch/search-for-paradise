/**
 * The visitor's address, for rate limits. Cloudflare sets CF-Connecting-IP itself, so
 * a visitor can't fake it. Never X-Forwarded-For: Cloudflare only adds to that header,
 * so its first entry is whatever the visitor sent. Without Cloudflare (`npm run dev`)
 * everyone shares one limit.
 */
export const visitorOf = (request: Request) => request.headers.get("cf-connecting-ip") || "local";
