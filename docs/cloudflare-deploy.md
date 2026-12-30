# Deploying the private preview to Cloudflare

Every push to `main` deploys, through Workers Builds. The site is at
<https://searchforparadise.com>, behind one password.

The Worker is set up in `cloudflare.config.ts`, not a Wrangler file, so the tool is `cf`
(Cloudflare's CLI, already in `node_modules`). Its login is separate from Wrangler's.

## 1. Once, from your Mac: the hotel files

Turn on R2 first (dashboard > **R2**; it can ask for a payment card, though our use is within the free
allowance). Leave public access off. Then:

```sh
npx cf auth login    # opens the browser; check the code matches, then approve
npm run cf:setup     # about 5 minutes
```

`cf:setup` checks the login, builds one file per place from `data/hotels/`, creates the bucket
`search-for-paradise-hotels`, stops if the bucket has any public address, uploads 852 files (16 MB)
and checks they all arrived. It deletes and deploys nothing. If it stops, run it again: it carries on.
Run it again after `npm run build:hotels` too.

With more than one Cloudflare account, put `CLOUDFLARE_ACCOUNT_ID=<id>` before both commands.

## 2. Dashboard: connect the repository

**Workers & Pages > Create application > Import a repository**, then choose `search-for-paradise`.

| Setting | Value |
| --- | --- |
| Project name | `search-for-paradise` (must match the config) |
| Production branch | `main` |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npm run deploy:cloudflare` |
| Builds for other branches | Off |
| Root directory | leave as it is |
| Build variables | none |

The site answers "Preview not configured" (503) until the password is added.

## 3. Dashboard: the secrets

The Worker > **Settings > Variables and Secrets > Add**, type **Secret** each time. Not the similar
list under **Build**: the site can't read that one. Deploys keep them.

Only secrets are kept: a deploy replaces every other setting changed in the dashboard with
`cloudflare.config.ts` (`--force` in `deploy:cloudflare`; without it, `cf` stops a deploy after any
dashboard edit, even a new secret).

| Name | Without it |
| --- | --- |
| `PREVIEW_PASSWORD` | Everything answers 503. Use a long random one |
| `AGODA_SITE_ID`, `AGODA_API_KEY` | No live hotel prices |
| `TRAVELPAYOUTS_TOKEN` | No flight prices |
| `TRAVELPAYOUTS_MARKER`, `TRAVELPAYOUTS_TRS` | No "See live flights" button |
| `ORS_API_KEY` | No road distances or drive times |

Optional: `SUGGEST_DAILY_CAP` (AI calls a day for everyone, default 200). Add it as a **Secret** like
the others, so that deploys keep it; it takes effect at once.

AI ideas need no key: they use Workers AI through the `AI` binding in `cloudflare.config.ts`.
`GEMINI_API_KEY` is still set on the Worker but nothing reads it, unless `AI_PROVIDER` is set to
`gemini` (with, optionally, `GEMINI_MODEL`). README, "AI route suggestions", says what to change first.

## The address

`domains` in `cloudflare.config.ts` lists `searchforparadise.com` and `www.searchforparadise.com`. Each
deploy makes sure both lead to the Worker: Cloudflare keeps their DNS records and certificates, and
replaces any other A, AAAA or CNAME record on those two names. Don't edit those records by hand; others
(email, say) are left alone.

`www`, the old `workers.dev` address and plain HTTP answer with a 301 to the same page on
`https://searchforparadise.com`, before the password is asked for (`src/lib/site-address.ts`).

## The password

Any username. Ten wrong passwords from one address lock that address out for 15 minutes, even with
the right one. Don't put the password in the address (`https://me:password@…`): browsers then refuse
the page's own requests. Every answer also tells search engines to keep out.

To change it, edit the secret. When the site opens to the public, remove the lock from
`worker/index.ts` and put back the static-file rule noted in `cloudflare.config.ts`.

## Undoing a deploy

The Worker > **Deployments** > an earlier version > **Rollback**.
