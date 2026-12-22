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

## Getting between stops

Each pair of stops on `/trip` gets a leg card on the travel day: the straight-line
distance, a rough guide (under 250 km "Usually ferry, boat, bus or van"; otherwise
"Usually by flight" when both stops have an airport, else "Long journey: check
options") and a link to 12Go. The app never states times, prices or schedules itself.
The rules are in `src/lib/legs.ts`.

- **Airports** (`src/data/place-airports.json`): the nearest airport with scheduled
  flights and an IATA code, within 80 km and in the same country, from OurAirports
  (public domain). Regenerate with `npm run build:airports` (downloads the file), or
  pass a local copy: `npm run build:airports -- /path/to/airports.csv`.
- **12Go names** (`data/12go-names.json`, `npm run build:12go-names`): for each place,
  the name 12Go's Timetable Service knows it by and 12Go's own URL slug, found only
  through the official Timetable Service. The script asks for all routes from a
  place under up to three names (ours, known corrections such as Denpasar → Bali,
  the other Ko/Koh spelling, the name without "Island"/"City"/"Province", an area's
  city). "Province … not found" moves on to the next name; a page of routes gives the
  name and, from its links (`/en/travel/{slug}/…`), the slug. One request at a time,
  30 s apart; it stops at any 403, 429 or bot check and after 3 errors or timeouts in
  a row, logs the HTTP status of every error, saves after every place, carries on
  where it left off, and checks entries over 30 days old again. 12Go can take over
  90 s to answer for a place with many routes, so a full run takes hours.
  Entries marked `"source": "reviewed"` were checked by hand and are never looked up
  or changed again: Jakarta, Ha Long, Tagaytay and Shah Alam keep their timetable names
  but have no slug, because 12Go's page for them pointed at a nearby place (Tangerang,
  the airport city; Quang Ninh, the province; Manila; Selangor, the state), so their
  legs show "Search on 12Go".
  `--first=150` does the full guides, areas and 150 biggest Agoda places;
  `--seeds-only` writes the 12 seeds known from earlier tasks.
  The server also looks up places missing from the file, in the background (at most
  30 a minute, 2 at a time), and learns slugs from the route links in leg timetables.
  After a timeout it waits 24 hours before asking again (after other errors, 10
  minutes; "not found" stands for 30 days). Spellings to try that 12Go has not yet
  confirmed (Koh Phangan, Hua Hin, Hai Phong) are only names to ask for: a place gets
  a slug, and so a route link, only from a lookup that worked.
- **Route links**: when both places' slugs are known, "See times & book on 12Go" goes
  to `https://12go.asia/en/travel/{from}/{to}?date=…&z=17995494`. Otherwise "Search on
  12Go" goes to `https://12go.asia/en/?z=17995494`. A slug is never guessed: 12Go
  answers a wrong one with a 404 page. 12Go's `/en/travel/` pages sit behind an AWS
  WAF bot check (HTTP 202, `x-amzn-waf-action: challenge`), so the app never requests
  them. When 12Go's place is not the stop itself, the card says so: "· via Gili
  Trawangan" (Gili Islands), "· from Puerto Princesa" (Palawan), "Search 12Go to Bali"
  when only that end is known, or "· 12Go lists both as Bali" (Canggu → Uluwatu).
- **Typical timetables** (`src/lib/timetable/`, `GET /api/timetable?from=&to=`): a leg
  card asks for 12Go's official Timetable Service once it scrolls into view. This is
  the only 12Go address the app requests. The server tries our place name (Koh/Ko
  spellings, then known corrections such as Denpasar → Bali, then an area's city; or just the
  name in `data/12go-names.json` when it has one),
  at most 4 requests per leg, 20 s timeout, and keeps each result for 24 hours
  (failures for 10 minutes; at most 30 requests a minute to 12Go per server; 60
  requests a minute per visitor). The HTML is turned into plain rows: no 12Go markup
  reaches our pages, and only https links on 12go.asia / 12go.com are kept. A page
  whose routes are not the leg asked for (12Go answered Hue → Hoi An with Hue → Da
  Nang) counts as no timetable. While it loads, the card says "Checking 12Go…". When
  there is one, the card shows one summary line per kind of transport, each with its
  own price (US$) and duration ranges, and a "Typical timetable" expander, and its
  route link replaces "Search on 12Go". Each
  lookup logs one line, e.g. `[timetable] phuket → koh-phi-phi: ok as
  Phuket/Koh-Phi-Phi, route link`.
- All 12Go links carry the affiliate id `z=17995494`, open in a new tab with
  `rel="sponsored noopener noreferrer"`, and the trip page says they are affiliate
  links.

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
