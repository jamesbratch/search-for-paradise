# Island Hopper (working title)

Mobile-first island-hopping trip planner for Southeast Asia. So far: pick dates and
search for places at `/`, then adjust the route, order and nights on a map at `/trip`,
and see each stop's hotels with live Agoda prices at `/trip/hotels`. Typing a country
in search offers AI route suggestions at `/suggest`.

The trip lives only in the URL, so a refresh keeps it:
`/trip?start=2027-11-03&end=2027-11-17&stops=agoda-9395:5,koh-lanta:5,area-ubud:4&adults=2&currency=USD`
(see `src/lib/trip-url.ts`). The line on the map shows route order, not a travel path.

```bash
npm install
npm run dev        # http://localhost:3000
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

`NEXT_PUBLIC_MAP_STYLE_URL` (optional) overrides the map style; see `.env.example`.

## Places

A stop is one of three kinds, merged in `src/lib/place-index.ts`:

| Kind | Example id | Source | Coverage |
| --- | --- | --- | --- |
| Curated | `koh-lanta` | `src/data/destinations.json`, hand-written | Full guide |
| Agoda city | `agoda-9395` | `src/data/places.json`, generated | Map & hotels |
| Area | `area-ubud` | `src/data/areas.json`, generated, approximate | Map & hotels |

The place index is for the server only; browsers search it through `/api/places?q=`.

To regenerate the two JSON files from Agoda's hotel data CSV (about 1.6 GB; keep it
outside this repo):

```bash
npm run build:places -- /path/to/agoda-hotels.csv
```

Curated coordinates are currently `unverified`, and areas are `indicative`.

## Hotels and live prices

Copy `.env.example` to `.env.local` and fill in `AGODA_SITE_ID` (the number alone) and
`AGODA_API_KEY` (the key alone). Only the server reads the key. Without them the app
still works, with "Check price on Agoda" links in place of prices.

- `GET /api/hotels?place=koh-lanta`: up to 500 hotels, most reviewed first, read from
  `data/hotels/<agodaCityId>.json`. A deployment must include that folder.
- `POST /api/prices`: live prices from Agoda's Affiliate Lite API (Hotel List Search),
  20 hotels per request. Prices are per night, **before taxes and fees**, for one room.
  Any failure gives `unavailable`, never a guess.

Regenerate the hotel files from the same CSV as the places:

```bash
npm run build:hotels -- /path/to/agoda-hotels.csv
```

Before going live:

- **Keep the Agoda address on HTTPS.** Agoda's guide lists `http://` and says to ask
  them about HTTPS. It worked when tested in December 2026, but confirm with your
  account manager that it is supported. Over `http://` the key would travel unencrypted.
- The 15-minute price cache and the limit of 30 requests a minute per address are held
  in memory: each server instance has its own, and a restart clears them.
- The rate limit trusts `x-forwarded-for`, so run the app behind a proxy that sets it.

## AI route suggestions

Searching for a country ("thai", "philippines") offers "Get suggestions for …". The
`/suggest` form sends only the country, dates, interests and pace to
`POST /api/suggest`; adults and currency stay in the browser.

The server sends the AI a list of up to 80 places in that country (full guides, areas,
and Agoda places with at least 50 hotels) and asks for 2–3 routes as JSON. It never
trusts the reply (`src/lib/suggest/validate.ts`): unknown or repeated places are
dropped, nights are rescaled to the trip length, and any text mentioning prices or
travel times is removed. Answers are cached for 24 hours per country, month, length,
interests and pace.

Set `GEMINI_API_KEY` in `.env.local`. Optional: `AI_PROVIDER` (default `gemini`),
`GEMINI_MODEL` (default `gemini-3.5-flash-lite`) and `SUGGEST_DAILY_CAP` (AI calls a
day for everyone, default 200). Each address may make 5 requests a minute and 30 a day.
Like the price cache, these counts are held in memory per server instance.

To add another provider, write a file like `src/lib/ai/gemini.ts` that implements
`AiProvider` and list it in `src/lib/ai/index.ts`.

On Gemini's free tier, Google may use the prompts to improve its products. The prompts
hold nothing personal, but use a paid tier if that matters.
