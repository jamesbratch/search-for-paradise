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

Optional: `SUGGEST_DAILY_CAP` (AI calls a day for everyone, default 200), and `TWELVE_GO_PREFETCH`
and `TWELVE_GO_RESOLVER`, which turn on the two background 12Go jobs when set to `on` ("12Go names",
below). Add them as a **Secret** like the others, so that deploys keep them; they take effect at once.
Delete one to turn its job off again. `TWELVE_GO_FORM`, added the same way and set to `on`, brings back
12Go's search form in a frame on leg cards, and its line in the privacy notice. Without it they link to 12Go, and `/embed/12go-form` is a 404.
Wait for 12Go's yes (`docs/cloudflare-plan.md`, section 10).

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
`worker/index.ts` (`/api/admin/` checks the password itself; add a limit on wrong guesses there) and put back the static-file rule noted in `cloudflare.config.ts`.

## 12Go names

**Paused:** both background jobs below are off until 12Go replies (`docs/cloudflare-plan.md`,
section 10). Visitors' own timetable requests go on, and so does the name lookup that starts when
a visitor opens a leg whose place has no 12Go name yet.

With `TWELVE_GO_RESOLVER` set to `on`, the site looks up one more place's 12Go name every 15 minutes
(a Cron Trigger, set up by the deploy). To see how far it is, open this in the browser, with the
usual password:

`https://searchforparadise.com/api/admin/12go-names?view=progress`

Each lookup is also one line in the Worker's **Logs**: search for `12go-resolver`.

With `TWELVE_GO_PREFETCH` set to `on`, the same run asks 12Go for one timetable at most between
traveller places under 250 km apart, so that visitors find them stored: 12Go takes 20 to 25 seconds
to answer for a route nobody has asked about lately. Whether or not it is on, timetables are kept for
a week; one over a day old is shown at once, and replaced in the background when a visitor opens it.

To review the names and keep them in the repository, from the project folder (`curl` asks for the
password; `-f` leaves the file alone if anything is wrong):

```sh
SITE=https://searchforparadise.com
curl -f -u preview "$SITE/api/admin/12go-names" -o data/12go-names-learned.json
curl -f -u preview "$SITE/api/admin/12go-names?view=lookups" -o data/12go-lookups.json
git diff data/          # review
npm test && npm run audit:12go
```

Then commit both files. This replaces the first file, so commit names learned by `npm run dev` first.
A wrong name: add the place to `data/12go-names.json` with `"source": "reviewed"` (and `"slug": null`
for none). That always wins, on the site too, from the next deploy.

## Undoing a deploy

The Worker > **Deployments** > an earlier version > **Rollback**.
