# Accounts and saved trips

Sign in with Google or an email with a link and a 6-digit code; no passwords. The privacy notice is `src/app/privacy/page.tsx`:
change it in the same commit as anything here that changes what is kept or who gets it.

## Try it locally

```bash
npm run accounts:setup      # once: a random secret and the local database's tables
npm run dev:cloudflare      # http://localhost:3001; sign-in links and codes appear in this terminal
```

`npm run dev` has no D1 database, so accounts are off there: no buttons, and 404 on their pages.
Local runs use a database on this computer and never send an email.

## Live

| Part | Where |
| --- | --- |
| Database | D1 `search-for-paradise-accounts`, made with jurisdiction `eu`, which can't be changed. `DATABASE` in `cloudflare.config.ts` |
| Tables | A deploy doesn't make them. Before deploying a new file in `migrations/`: `npx cf d1 migrations apply e9c62ddc-dc32-4741-a16b-b193da0d0637` |
| Backups | D1 Time Travel: 7 days on the Workers Free plan. **30 days on Workers Paid**: change the privacy notice first |
| Email | Resend, from `signin@searchforparadise.com`, replies to `hello@`, as HTML and plain text. `src/lib/accounts/email.ts` |
| Google | Redirect address `https://searchforparadise.com/api/auth/callback/google`; scopes `openid email` |

Secrets on the Worker: `BETTER_AUTH_SECRET` (a new one signs everybody out), `RESEND_API_KEY`,
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Without either of the first two, accounts are off;
without the Google pair there is no Google button. Never set `MAGIC_LINKS_TO_CONSOLE` there.

## What is kept

| Table | Holds |
| --- | --- |
| `user` | The email address. `name` is always "" and `image` empty. |
| `account` | Google's id number for the person, to recognise them next time. No Google tokens. |
| `session` | A random token and dates. No IP address, no browser string. Ends after 30 days. |
| `verification` | A sign-in link or code not used yet: a hash (keyed, for the code), the address, and wrong tries of the code. 10 minutes. |
| `trips` | Name, and the trip as in its link. At most 100 a person. |
| `share_links` | The link's token, and when it was made or stopped. |

The cron run deletes sessions and links past their time.

## How it works

- `src/lib/accounts/` holds everything; `platform.accounts` is null wherever accounts are off.
- Better Auth does the sign-in. Of its own addresses only Google's callback is open; the rest is
  reached through `src/app/api/account/`.
- A link opens a page with a button, as mail scanners open links too. The button uses it up.
- The same email has a 6-digit code (Better Auth's `email-otp`), typed on the page that sent it, for
  when a junk folder disables the link. Signing in uses up both. A new email replaces the last code.
- Wrong codes: a code stops after 5. In a day, 10 per address and 20 per visitor (an IPv6 /64 is one),
  counted in SharedState by `code-guard.ts`. After that the link still works.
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
`npm run check:mobile` checks the maps at 390 px wide in this computer's Chrome, on the built
Worker (offline): the trip map, its panel and full screen, My trips and a shared trip.
