# Analytics

Nothing here uses a cookie or says who did what. The privacy notice (`src/app/privacy/page.tsx`)
describes both parts: change it in the same commit as anything here that changes what is measured.

## Visits: Cloudflare Web Analytics

There is no code for it in the app. Cloudflare adds its script to each page on the way out ("automatic
setup"), which it turned on by itself with the domain on 27 December 2026. Don't add the script by hand
too: a page can only have one.

- See it: Cloudflare dashboard > **Web Analytics** > `searchforparadise.com`.
- It leaves out visitors in the EEA, the UK and Switzerland, the default on the Free plan. To count them:
  **Manage site > Enable**. The privacy notice stays true either way.
- It gets a page's address without anything after the "?", so no trip dates or places. For a shared trip
  that address holds the share link's code.

## Daily totals

One number per event and day (UTC) in D1, table `daily_counts`: trips created, saved and shared, places
added, and links followed to each partner. See them at <https://searchforparadise.com/totals>, signed in
as hello@searchforparadise.com; everyone else gets a 404 (`src/lib/accounts/owner.ts`).

- The browser sends an event's name to `POST /api/count` with `navigator.sendBeacon` (`src/lib/counts/`);
  a visitor can send 60 a minute. Saving and sharing are counted by the server, once each has worked.
- Partner links are only listened to (`src/components/CountClicks.tsx`), never changed. "Search this
  leg on 12Go" is one of them. With `TWELVE_GO_FORM` on it is a button that opens 12Go's form, and the tap
  on it is counted (`src/components/TwelveGoSearch.tsx`); correct the note on `/totals` if that is turned on.
  Never count anything in 12Go's form or its frame: their affiliate rules restrict iframe use.
- "Created" is a trip made with the form or "Use this route", not one changed with "Edit".
- They are for trends, not accounts: a browser may drop one, and a script could send false ones.

`npm run dev` has no D1 database, so nothing is counted there and `/totals` is a 404.
