// The site's one address. worker/index.ts sends its others here before anything else, so
// the password is never asked for, or sent, anywhere but on the site itself over HTTPS.

/** Also in cloudflare.config.ts, with www, as the Worker's custom domains. */
export const SITE_HOST = "searchforparadise.com";
export const CONTACT_EMAIL = `hello@${SITE_HOST}`;

/**
 * Where a request belongs instead: from www, the workers.dev address or plain HTTP to the
 * same page on the site. Null on the site itself, and anywhere else (a local server).
 */
export function siteAddressFor(requestUrl: string): string | null {
  const url = new URL(requestUrl);
  const isSite = url.hostname === SITE_HOST;
  const isOther = url.hostname === `www.${SITE_HOST}` || url.hostname.endsWith(".workers.dev");
  if (!isOther && !(isSite && url.protocol === "http:")) return null;
  return `https://${SITE_HOST}${url.pathname}${url.search}`;
}
