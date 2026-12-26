# Accounts and saved trips (local trial)

On the `accounts-trial` branch only. Nothing is deployed: there is no production database, no
secret on the Worker and no email provider.

## Try it

```bash
npm run accounts:setup      # once: a random secret and the local database's tables
npm run dev:cloudflare      # http://localhost:3001; sign-in links appear in this terminal
```

`npm run dev` has no D1 database, so accounts are off there: no buttons, and 404 on their pages.

**Google (optional):** make an OAuth client (type "Web application") in the Google Cloud console,
with the redirect address `http://localhost:3001/api/auth/callback/google`. Put its
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.development.local`. Without them there is
no Google button.

## What is kept

| Table | Holds |
| --- | --- |
| `user` | The email address. `name` is always "" and `image` empty. |
| `account` | Google's id number for the person, to recognise them next time. No Google tokens. |
| `session` | A random token and dates. No IP address, no browser string. Ends after 30 days. |
| `verification` | A sign-in link not used yet: a hash of its token, and the address. 10 minutes. |
| `trips` | Name, and the trip as in its link. At most 100 a person. |
| `share_links` | The link's token, and when it was made or stopped. |

The cron run deletes sessions and links past their time.

## How it works

- `src/lib/accounts/` holds everything; `platform.accounts` is null wherever accounts are off,
  which includes any Worker without the D1 binding, `BETTER_AUTH_SECRET` and
  `MAGIC_LINKS_TO_CONSOLE=1`. `cloudflare.config.ts` declares the database for local runs only.
- Better Auth does the sign-in. Of its own addresses only Google's callback is open; the rest is
  reached through `src/app/api/account/`.
- A link opens a page with a button, as mail scanners open links too. The button uses it up.
- Limits: 5 links a minute per visitor, 5 an hour per address (counted under a keyed hash in
  SharedState), 30 other requests a minute per visitor.
- After sign-in, `next` can only lead to My trips or to a trip rebuilt by `parseTripParams`.
- A trip opened from My trips has `&saved=<id>` in its address, which stays through edits, "Edit"
  and the hotels screen. Its owner gets "Save changes" and "Save as new trip"; for anyone else
  with that address it is an ordinary trip. A share link shows the changes too.
- From someone else's share link, a signed-in person gets "Save a copy"; a guest gets "Save trip"
  in the planner.
- Deleting the account needs a sign-in in the last 15 minutes and removes every row above.

## Checks

`src/lib/accounts/accounts.test.ts` runs every flow on a local D1 with Google mocked.
`npm run check:cloudflare -- --accounts` does the same on the built Worker, and measures CPU.

## Before it could go live

A production D1 and its migration, an email provider in place of the console, the secrets on the
Worker, a fixed site address for links, a privacy notice, and CPU within the plan's limit.
