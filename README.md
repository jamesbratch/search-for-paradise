# Search for Paradise

Mobile-first island-hopping trip planner for Southeast Asia. So far: pick dates and
search for places at `/`, then adjust the route, order and nights on a map at `/trip`,
and see each stop's hotels with live Agoda prices at `/trip/hotels`. Typing a country
in search offers AI route suggestions at `/suggest`; describing the trip in words offers
places to add, on the same page.

The trip lives only in the URL, so a refresh keeps it:
`/trip?start=2027-11-03&end=2027-11-17&stops=agoda-9395:5,koh-lanta:5,area-ubud:4&adults=2&currency=USD`
(see `src/lib/trip-url.ts`). The line on the map shows route order, not a travel path.

```bash
npm install
npm run dev        # http://localhost:3000
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

Cloudflare version (vinext). A push to `main` deploys the private preview: see
`docs/cloudflare-deploy.md` (and `docs/cloudflare-plan.md` for the reasons). Locally:

```sh
npm run build:place-hotels -- --local   # hotel files into the local private bucket
npm run dev:cloudflare                  # http://localhost:3001, real keys from .env.local
npm run build:cloudflare
npm run check:cloudflare                # every route and CPU times, offline with mocks
npm run check:cloudflare -- --serve     # the built Worker with mocks, port 8790
npm run check:cloudflare -- --accounts  # accounts (docs/accounts.md)
npm run check:mobile                    # the maps at 390 px in Chrome, offline with mocks
```

The preview needs a password (`PREVIEW_PASSWORD`, any username; `src/lib/preview-lock.ts`).
Locally it applies only if `.env.local` has one.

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

**Areas** (`AREAS` in `scripts/build-places.mjs`) are towns that Agoda files under a
bigger city: the hotels whose address or name contains the town's name (after removing
misleading phrases such as "Kuta Sel.", South Kuta), each hotel given to one area only
(the nearest of those it names). An area's position is the median of its hotels and
`spreadKm` the distance holding 90% of them; it is left out with fewer than 10 hotels
or when its hotels centre over 15 km from the town (whose approximate centre is in the
config for this check only). The hotels screen likewise shows each hotel in one area
only. Two extras: `nearby` words count only close to the area's own hotels ("San
Vicente" within 5 km of Port Barton, which is in that municipality; plain "Cebu" within
3 km of Cebu City), and `alsoCities` gives an area every hotel of another Agoda city:
"Mactan (Lapu-Lapu)" has replaced Agoda's small "Lapu-Lapu City", whose hotels it
shows too, and older links with Lapu-Lapu City open Mactan (`MOVED_PLACES` in
`src/lib/regions.ts`). Two towns Agoda lists twice, Pagadian and Tanjong Malim, are one
place each in the same way, with both listings' hotels; the hotel files in the R2 bucket
follow at the next `npm run cf:setup`. The Gili Islands area is retired (`src/data/retired-areas.json`)
so older links still open.

**Regions** (`src/lib/regions.ts`): Bali, Badung, Lombok, Palawan, Cebu, Bohol, Ilocos
Norte, Ilocos Sur and the Gili and Perhentian islands are too big to be one stop.
Searching one asks "Palawan is a province: where will you stay?" and offers its towns;
only Bali and Lombok also offer "Not sure yet: all of Bali". AI suggestions never offer
the others and show the question if the model names one anyway. A trip link holding one
(made before the split) still opens, with "Palawan is now split: pick where you’ll stay"
on that stop. A trip with all of Bali or Lombok and one of its towns gets the note
"Gili Trawangan is in Lombok. Remove ‘all of Lombok’?" on the region stop; nothing is
removed until Remove is pressed.

**Suggestions** under "Your places" (`src/lib/suggest-places.ts`) come from our own
data only: positions, countries and hotel counts, never descriptions. They are drawn
from the traveller places in `src/data/traveller-places.json`: the 5 full guides, every
area and the ~60 popular places looked up for Klook. With places chosen, "Near your
places" shows up to 6 within 150 km of a chosen stop, in its country, nearest first
(then most hotels), with the distance ("Gili Air · 5 km"). Fewer than 3 adds other
places with 30+ hotels within 150 km, then the same country further away. Chosen places,
regions that can't be a stop, and Bali or Lombok once one of their towns is chosen are
never offered. An empty trip shows "Popular in Southeast Asia": 8 traveller places with
the most hotels, at most 2 per country, from at least 4 countries; Thailand's are the
full guides and whole regions are left out.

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
- Rate limits are per `cf-connecting-ip`, which Cloudflare sets. Without Cloudflare,
  everyone shares one limit.

## Getting between stops

Each pair of stops on `/trip` gets a leg card on the travel day. What it shows is one
object, `LegTransport` (`src/lib/leg-transport.ts`: tier, modes, duration, road distance,
drive time, source, one 12Go button, and at most one of Aviasales' or Klook's), made from
the facts in `src/lib/legs.ts`. The first tier that fits:

1. **timetable**: 12Go has typical times, whatever the distance, short boat hops and local
   rides too. Each mode with its typical price and time (a price range over three times its lowest
   shows as "from US$12"; the open timetable has it whole), and the route's page on 12Go when
   both slugs are known, else "Search this leg on 12Go".
2. Without a timetable, always with "Search this leg on 12Go":
   - **flight**: usually flown (250 km or more with an airport at both ends, or a far
     airport, below). Aviasales leads; 12Go is one quieter line.
   - **road**: by the road's length, under 30 km "Local trip · usually tricycle, taxi or
     van", else "Usually bus or van", with "120 km by road · about 2 h 40 min without
     traffic" from openrouteservice (below), which
     knows no traffic. Until the length is known, a leg of 30 km or more in a straight
     line is a bus or van, as the road is longer still. A distance or time is never
     estimated.
   - **boat**: no road goes all the way. "Usually by boat · check locally or
     search 12Go", never a drive time.
   - Road and boat legs get one Klook link, a search for private transfers, when an end is
     an airport town (its airport within 15 km) or one of `MAJOR_HUBS` (`coverage.ts`).

"(rough guide)" ends the last of a card's rough lines, once. On a road leg under 30 km the
12Go link is quiet, plain text, with or without a timetable: few book a local ride ahead.

A card never has two 12Go links. A flight leg with a timetable keeps Aviasales' prices and
button beside the one 12Go link. The app never states times, prices or schedules of its own.

A road goes all the way when both places are on one piece of land
(`src/data/landmasses.json`, from Natural Earth's public-domain coastlines, with bridges
and coarse coasts corrected by hand: `npm run build:landmasses`) and neither is one that
only boats reach.

On a leg over 500 km, a place without an airport uses one up to 300 km away in its
country (`src/data/far-airports.json`): the nearest with tickets for the leg's month or
the two either side, and the card says "Nearest airport with flights: Ninoy Aquino (MNL),
a long road trip from Sagada" ("a long trip by boat and road" when no road leads there),
never how long. At most 10 airport pairs are tried, one search each, remembered for 7
days. With no tickets from any of them no airport is named.

The places only boats reach are listed by hand in `src/lib/islands.ts`.

- **Airports** (`src/data/place-airports.json`): the nearest airport with scheduled
  flights and an IATA code, within 80 km and in the same country, from OurAirports
  (public domain). Regenerate with `npm run build:airports` (downloads the file), or
  pass a local copy: `npm run build:airports -- /path/to/airports.csv`.
  Where the nearest in a straight line is across the water, `src/data/airport-overrides.json`
  names the airport travellers use instead, with the reason and the date checked (Moalboal:
  Cebu's, not Bohol's; Anda: Bohol's, not Camiguin's). An override wins and may be over
  80 km away; the build stops if its code is not in OurAirports' data.
  The build also writes `src/data/other-airports.json`: the airports to turn to, nearest
  first and by the same rule, when the first has no flight data. An override with
  `"fallbackOnly": true` adds one there and leaves the nearest alone (Port Barton: San
  Vicente first, then Puerto Princesa, 87 km away).
- **12Go names** (`data/12go-names.json`, `npm run build:12go-names`): for each place,
  the name 12Go's Timetable Service knows it by and 12Go's own URL slug, found only
  through the official Timetable Service. The script asks for all routes from a
  place under up to three names (ours, known spellings such as Krabi (Ao Nang) → Ao
  Nang, the other Ko/Koh spelling, the name without "Island"/"City"/"Province"; never
  an area's city). "Province … not found" moves on to the next name; a page of routes
  gives the name and, from its links (`/en/travel/{slug}/…`), the slug. **A slug is
  only ever the place itself or a spelling of it**, never a parent island, region,
  province or another place (`isOwnSlug`); the only exceptions, approved by hand, are
  Cameron Highlands → `tanah-rata` and Phan Thiet → `mui-ne`. One request at a time,
  30 s apart; it stops at any 403, 429 or bot check and after 3 errors or timeouts in
  a row, logs the HTTP status of every error, saves after every place, carries on
  where it left off, and checks entries over 30 days old again. 12Go can take over
  90 s to answer for a place with many routes, so a full run takes hours.
  `npm run build:12go-names -- --traveller` asks only about the traveller places
  (full guides, areas and every id in `src/data/traveller-places.json`), those never
  tried first, biggest first, with the same pauses and stops; slugs the app already
  learned while running count as checked. It uses **pair lookups**: 12Go's pages of
  all routes from a big place time out (504) after minutes, so it asks instead for a
  single route to the place from its nearest 1–3 places with a confirmed slug in the
  same country, within 300 km (Bangkok → Hua Hin, Dumaguete → Cebu City), trying the
  place's name candidates. The slug is stored only when the route link from that
  neighbour confirms it and it passes the name rule; a 404 naming the place moves on
  to its next name. A place with no such neighbour falls back to its page of all
  routes. `--all-routes` forces the old method; `--pair` uses pairs for a full run.
  Entries marked `"source": "reviewed"` were checked by hand and are never looked up
  or changed again: Jakarta, Tagaytay, Shah Alam, Canggu, Uluwatu, Palawan,
  Bohol and the Gili Islands have no slug, because 12Go's page for them pointed at
  another place (Tangerang, Manila, Selangor, Bali, Puerto Princesa,
  Tagbilaran, Gili Trawangan).
  `--first=150` does the full guides, areas and 150 biggest Agoda places;
  `--seeds-only` writes the 12 seeds known from earlier tasks.
  `npm run build:12go-names -- --harvest` reads, once each, the page of all routes
  from every place with a confirmed slug (hubs: Bangkok, Phuket, Krabi/Ao Nang,
  Koh Samui, Surat Thani, Chiang Mai, Hanoi, Ho Chi Minh City, Da Nang, Bali, Lombok,
  Manila, Cebu City, Puerto Princesa, El Nido, Coron, Kuala Lumpur, Penang,
  Singapore, Phnom Penh, Siem Reap; a hub with no confirmed slug yet is skipped) and
  matches each route's destination against our places: a place learns the slug (and
  12Go's name for it, as `"source": "timetable"`) only when the route link's slug is
  the place itself or a spelling of it, ignoring hyphens, spaces, Ko/Koh, "Island" and
  accents. A slug that fits two places of the same name is skipped; a place named
  exactly so wins over one that matches only without its bracket. It never replaces a
  reviewed entry or a fresh confirmed slug. Same gentle rules: 30 s between requests
  (240 s timeout per page), stops at a block and after 3 errors in a row, saves after
  every page. Smaller places go first and the hubs last, smallest first. A page that
  times out or answers 504 is too big: it is skipped for 7 days
  (`data/12go-harvest-skips.json`), the script waits 60 s and carries on; this does
  not count as an error, but 5 such pages in a row stop the run. `--harvest --dry-run --cache=DIR` does the same from pages saved in DIR
  only, with no requests and nothing saved (`--cache=DIR` on a real harvest saves
  each page there for later dry runs).
  The server also looks up places missing from the file, in the background (at most
  30 a minute, 2 at a time), and learns slugs from the route links in leg timetables.
  After a timeout it waits 24 hours before asking again (after other errors, 10
  minutes; "not found" stands for 30 days). Spellings to try that 12Go has not yet
  confirmed (Koh Phangan, Hua Hin, Hai Phong) are only names to ask for: a place gets
  a slug, and so a route link, only from a lookup or route link that confirmed it.
  Names whose bracket only says which one is meant, Kuta (Lombok), Long Beach (San
  Vicente) and Krabi (Ao Nang), are tried and accepted only in full (or as Ao Nang):
  never Bali's Kuta, the San Vicente municipality or Krabi town. A bracket alone is
  never a spelling of the place: in our names it is usually the province (Khao Sok
  (Suratthani), Koh Jum / Koh Pu (Krabi)).
- **Route links teach names**: a leg's timetable route counts as the leg's when its
  slugs are the names asked for, the known slugs, or spellings of the places' names
  (hyphens, spaces, Ko/Koh, "Island", accents and brackets ignored: `koh-phangan` for
  Koh Pha-ngan), and the slug is then learned for the place. 12Go words its 404 its
  own way ("Destination 'koh pha ngan' not found" for Koh-Pha-ngan), so names are
  compared by letters and digits only and the next spelling is tried; before this, a
  leg to Koh Pha-ngan stopped at the first 404 and never asked for Koh-Phangan.
- **Learned names** (`data/12go-names-learned.json`): a slug the server confirms while
  running (from a leg's route link or a lookup, with the same checks) is written there
  with `"source": "runtime"` and its date, read back at start and merged over
  `data/12go-names.json` (a hand-reviewed entry always wins). Entries that fail the
  checks are dropped when read. On Cloudflare the `12go` Durable Object keeps them
  instead.
- **Background resolver** (`src/lib/timetable/resolver.ts`, Cloudflare only): paused until
  12Go agrees (`docs/cloudflare-plan.md`, section 10). With `TWELVE_GO_RESOLVER=on`, a cron run
  every 15 minutes looks up one place at most, inside the `12go` Durable Object, so it
  shares the block gate and the live app uses a new name at once. Pair lookups from the 5
  nearest places in the country with a confirmed slug, plus the nearest major hub
  (`MAJOR_HUBS`), 30 s apart, at most 8 requests. Order: traveller places never tried, no
  route from neighbours, timed out, other places by hotel count, entries over 30 days
  old. "Not found" and "no route" stand for 30 days; a failure waits a day, doubling; 3
  failures in a row rest it for an hour, doubling up to a day. Before all of these go
  the reviewed places in `RECHECK` (`coverage.ts`: Canggu, Uluwatu, Jakarta): a
  slug of their own, by the usual rule, is used, and anything else leaves the review as
  it is; and the places in `PRIORITY` (Sagada, asked from Quezon City, and Bataan). It never asks about other reviewed entries, places sharing a name (`sameNamePlaces`: match those by hand), or
  countries without a confirmed place (Myanmar, Brunei, Timor-Leste). Checking and
  committing its results: `docs/cloudflare-deploy.md`.
- **Coverage audit** (`npm run audit:12go`, no requests): every place's status, every pair
  of traveller places within 300 km and the biggest places missing, in `reports/` (not
  committed). Lookups that gave no slug are in `data/12go-lookups.json`.
- **Blocks**: a 403, 429 or WAF/bot check from 12Go stops every request to 12Go,
  timetables and name lookups alike, for 6 hours, doubling on each block in a row up to
  48 hours, and back to 6 once 12Go answers normally. Each block is logged with its
  reason and the time requests start again (`[12go] blocked (HTTP 403): …`).
- **Route links**: when both places' slugs are known, "See times & book on 12Go" goes
  to `https://12go.asia/en/travel/{from}/{to}?date=…&z=17995494&sub_id=sfp-deeplink`.
  (`sfp-deeplink` shows these bookings by source in 12Go's stats); otherwise the card has
  "Search this leg on 12Go" (below). While 12Go is still being asked, a ground leg offers the route
  page if both slugs are known, and nothing if not. A slug is never
  guessed: 12Go answers a wrong one with a 404 page. 12Go's `/en/travel/` pages sit
  behind an AWS WAF bot check (HTTP 202, `x-amzn-waf-action: challenge`), so the app
  never requests them. The transport lines from a timetable sit under the label
  "Typical prices from 12Go · not live".
- **Typical timetables** (`src/lib/timetable/`, `GET /api/timetable?from=&to=`): a leg
  card asks for 12Go's official Timetable Service once it scrolls into view. This is
  the only 12Go address the app requests. The server tries our place name (Koh/Ko
  spellings, then known spellings; never an area's city; or just the name in
  `data/12go-names.json` when it has one),
  at most 4 requests per leg, 30 s timeout with one more try after a timeout, and keeps
  each result, "no routes" too, for 24 hours (failures are never kept; at most 30 requests a minute to 12Go per server; 60
  requests a minute per visitor). The HTML is turned into plain rows: no 12Go markup
  reaches our pages, and only https links on 12go.asia / 12go.com are kept. A page
  whose routes are not the leg asked for (12Go answered Hue → Hoi An with Hue → Da
  Nang) counts as no timetable. When a route has both boats and road transport, the
  card lists boats first. 12Go files a trip with a boat in it under its land part, and
  only the class names say so ("Van + Ferry" for Koh Rong to Kep), so `rowMode` shows
  "Boat + van" when a class names a boat and no road goes there (`crossesWater`), or when
  every class names one. When a timetable to or from such an island names no boat at all,
  the card says "Koh Rong is an island: this trip starts with a boat to the mainland.",
  with no time or price for it, as 12Go gives none. Under every typical timetable it says "Seasonal boats may not
  appear here: check your date on 12Go.", as 12Go's service takes no travel date, so
  high-season boats may be missing. While it loads, the card says "Checking 12Go…",
  then "Still checking 12Go…" after 5 s. If 12Go can't be had, it says "Typical times
  unavailable right now: check 12Go for live times."
  Without a timetable the card falls to the next tier (above). When
  there is one, the card shows one summary line per kind of transport, each with its
  own price (US$) and duration ranges, and a "Typical timetable" expander, whose
  routes have no links of their own: the card's one 12Go button is above. Each
  lookup logs one line, e.g. `[timetable] phuket → koh-phi-phi: ok as
  Phuket/Koh-Phi-Phi, route link`.
- **"Search this leg on 12Go"**: a leg card with no typical timetable, or with one but
  without both slugs, has this plain link in a new tab (on flight legs "Ferry or bus
  instead? Search on 12Go"). It goes to the route's page with the travel date where both
  slugs are known, as above, else to 12Go's front page
  (`https://12go.asia/?z=17995494&sub_id=sfp-deeplink`), as a slug is never guessed.
- **12Go search form, off unless `TWELVE_GO_FORM=on`**: 12Go's affiliate rules restrict
  iframes, so nothing on the site frames 12Go until they agree. Off, `/embed/12go-form` is
  a 404. The rest of this and the next point describe it when on.
  (`src/components/TwelveGoSearch.tsx`, `src/lib/twelve-go-form.ts`,
  `src/app/embed/12go-form/route.ts`): a leg card with no typical timetable, or
  with one but without both slugs, shows "Search this leg on 12Go".
  Tapping it shows "Set the date to Thu 4 Feb, your travel day." (the day the
  traveller leaves the earlier stop; the form takes no date of ours) and 12Go's own
  search form (from the affiliate dashboard's Search form constructor), prefilled with
  both place names in plain form ("Kuta (Lombok)" → "Kuta Lombok", "Hua Hin / Cha-am"
  → "Hua Hin"), `data-sub_id="sfp-leg"` so leg-card bookings show by source in 12Go's
  stats, and `data-adaptive="1"` (the form script's full-width mode, fields stacked
  under 400px).
  - **Isolated**: the form never runs on the trip page. It sits in an iframe of our
    own tiny page, `/embed/12go-form?from=&to=&sub_id=`, which holds only the
    builder's embed and the mandatory "Powered by 12Go system" link
    (`https://12go.asia/?z=17995494&sub_id=sfp-leg`). The iframe has
    `sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"`
    (no `allow-same-origin`, so 12Go's script cannot reach our page, cookies or
    storage), `referrerpolicy="no-referrer"` and `loading="lazy"`, and is as tall as
    the form says it is (the embed page posts its height; the card accepts it only
    from its own frame, 120–1200px).
  - **Checked parameters**: from/to may hold only letters, digits, spaces and hyphens
    (at most 60), sub_id only one of ours (`sfp-leg`); anything else gets a 400 with
    nothing of 12Go's. The page may be framed only by our own pages
    (`frame-ancestors 'self'`) and is `noindex`.
  - **Find Tickets** opens 12Go in a new tab (the form's own `target="_blank"`, out of
    the sandbox), e.g. `/en/travel/kuta-lombok/gili-trawangan?date=…&z=17995494&sub_id=sfp-leg`.
  - **Sandbox fix**: the form script calls jQuery 1.11's `show()` on its own script
    tag, which in a sandbox without same-origin throws and leaves "Find Tickets"
    unwired; the embed page styles `script[data-one2go]` as displayed (empty) so it
    does not.
  - Searching and booking happen
    on 12Go, not in the app; our server never contacts 12Go for the form.
- **Third-party script, for the privacy/cookie notice (Task 8)**: nothing from 12Go
  loads until the traveller taps the button. After the tap, their browser loads, in
  the sandboxed frame, from `cdn0.trainbusferry.com` (the form script, its CSS, logo
  and an icon font), `ajax.googleapis.com` (jQuery 1.11.0, which the form script loads
  itself) and a counter request to `agent.12go.asia/tools/form/cnt.php` carrying our
  affiliate id and sub_id. The frame has an opaque origin, so these requests carry no
  cookies of ours and 12Go cannot set first-party cookies on our site; third-party
  cookies of 12Go's or Google's may still apply as the browser allows. The notice
  should name 12Go (and Google's CDN) as third parties that load only on request.
  Each open form is its own frame and loads the form script again (12Go sends no
  cache headers).
- All 12Go links carry the affiliate id `z=17995494`, open in a new tab with
  `rel="sponsored noopener noreferrer"`, and have the "Affiliate" tag, as Aviasales' and
  Klook's do; the route list ends with one sentence saying what it means
  (`src/components/Affiliate.tsx`).

## Road distances (openrouteservice)

`src/lib/roads/service.ts`, `GET /api/road?from=&to=`: the `driving-car` distance and drive
time of a road leg, asked for once 12Go has answered without a timetable. Never for island
or flight legs: the route refuses them (`isRoadLeg`).

- One lookup per leg, both directions together, kept for good in the `roads` Durable Object
  ("no road found" too). After 90 days it is asked for once more; the old answer shows
  meanwhile, and stays if that fails. In `npm run dev` answers last until a restart.
- At most 20 lookups a minute and 1,000 a day, half the free plan, as our windows and
  theirs don't start together. After a 401, 403 or 429 nothing is asked for an hour; after
  another error, not that leg for 10 minutes. The card then has no drive time.
- On Cloudflare the 15-minute cron run also looks up five legs without an answer, in the
  same object and under the same caps, so a drive time is there before anyone asks. The legs
  are every pair `isRoadLeg` accepts (`src/lib/roads/legs.ts`, about 18,800): between two
  traveller places first (170, a day's work), then from one, then the rest (about 40 days in
  all), the shortest first. One that fails is asked for again a day later. When all are
  stored it asks nothing. Each is a line in the Worker's **Logs**: search for `[roads]`.
- Ferries are avoided, and the nearest road may be up to 5 km from the place's point.
- Only the two places' coordinates are sent. The key stays on the server, in a header.
- A drive time whose average speed is over the country's cap (`src/lib/roads/speed.ts`: 85
  km/h in Thailand, Malaysia and Singapore, 65 in Vietnam and Cambodia, 55 elsewhere, the
  lower one across a border) is left out: the card says "83 km by road (rough guide)". It
  stays stored as it came; times are never adjusted.
- While a road distance shows, the route list ends with "Road distances and times: ©
  openrouteservice by HeiGIT | Data from OpenStreetMap". Results are CC BY-SA 4.0.

Setup: `ORS_API_KEY` in `.env.local` and as a secret on the Worker. Without it nothing is
looked up.

## Flight prices (Travelpayouts / Aviasales)

**Which airports are searched** (`src/lib/flights/airports.ts`): a city with several
airports is searched by its city code (Singapore SIN, Jakarta JKT, Kuala Lumpur KUL,
Bangkok BKK, Yogyakarta JOG, Bandung BDO), and the card names the airports of the
cheapest ticket, "Cheapest ticket: Phuket (HKT) to Changi (SIN)"; its figures are for
that pair only. Manila is MNL alone: Clark (CRK) is a city of its own to Travelpayouts.
An airport with no tickets from or to anywhere in any month, or one Travelpayouts
doesn't know, gives way to the next nearest, and the card says so: "Flights from Puerto
Princesa (PPS), the nearest airport with flight data". An airport that is only quiet on
this route is not replaced. Which airports have nothing is remembered for 7 days.

On a leg the card shows as a flight (an airport at each end, 250 km or more apart),
the card asks `/api/flights` once it is on screen, and shows what recent Aviasales
searches found for the two airports in the leg's month:

- "✈ Direct flights found · about 1 h 30 min · from US$31": a non-stop ticket was
  found; the time is the median `duration_to` of the non-stop tickets (to 5 min) and
  left out when the API gives none; the price is the cheapest non-stop one.
- "✈ No direct flights found in recent searches · usually 1 stop via Ho Chi Minh City ·
  about 4 h 10 min · from US$108": no non-stop ticket; the most common number of
  `transfers` and the cheapest price. The time is `duration`, the whole trip with the
  waits (`duration_to` is time in the air only), of all those tickets; when the longest is over 25% more than the shortest it
  is "fastest 3 h 10 min · from US$108, taking 13 h 10 min", with the cheapest ticket's
  own time where that differs. "usually" needs three tickets: with fewer the line has no
  such word and ends "· from 1 recent search" or "· from 2 recent searches". The city shows when most of those tickets change there (names in
  `src/lib/flights/cities.ts`, else the airport code). What the data doesn't give is
  left out.
- Always followed by "From recent searches in February 2027 on Aviasales, not live.":
  the prices are for the leg's whole month, not only its day.
- When that month has no tickets, the nearest month that has some, up to 2 months
  either side (the later one of a pair first, never a past one). The line then ends "·
  from recent searches in March 2027", with "No recent data for February 2027. Prices
  are from Aviasales, not live." under it. All of a card's figures are for one month.
- With nothing found there either: "No recent flight data: search live below." The card
  never says a flight
  does not exist. "Nearest airports: X (ABC) and Y (DEF)" stays.
- "See live flights" opens Aviasales' search (`https://www.aviasales.com/search/MNL0402CEB2`:
  origin, DDMM, destination, adults) as a Travelpayouts partner link with
  `sub_id=sfp-flight`, in a new tab (`rel="sponsored noopener noreferrer"`), with the
  "Affiliate" tag. If the link can't be converted the button is hidden: never
  a plain Aviasales link.
- Flights lead on these legs: 12Go's "Checking 12Go…" and "Typical times unavailable"
  lines are hidden, and the 12Go search button gives way to one quieter line, "Ferry or bus instead? Search on
  12Go", which opens the same sandboxed form. When 12Go has a typical timetable for
  the leg it still shows, with its route link instead of that line.
- A flight found by both answers (same departure, airline and flight number) counts
  once.

Not used: Travelpayouts' `data/routes.json`. The copy served in December 2026 still
lists Air Mekong, which stopped flying in 2013, so it can't say a direct flight exists.

Setup: put `TRAVELPAYOUTS_TOKEN` (API token), `TRAVELPAYOUTS_MARKER` (partner id) and
`TRAVELPAYOUTS_TRS` (project id) in `.env.local` (names in `.env.example`). Only the
server reads them; the token goes in the `X-Access-Token` header, never in a URL, a
log line or an answer to the browser, and logs carry HTTP status codes only. Without
the token the card says recent prices are unavailable; without the marker or project
id there is no button.

Endpoints (`src/lib/flights/service.ts`):

- `GET https://api.travelpayouts.com/aviasales/v3/prices_for_dates`: twice per leg
  (`direct=true` and `direct=false`), `departure_at` = the leg's month, `one_way=true`,
  `currency=usd`, `sorting=price`, `limit=30`, `market` = the origin's country
  (`ph`, `th`…), then `us` if that market has nothing. If both have nothing, once more
  without `departure_at` (`limit=1000`), which gives every month's tickets: at most 4
  more calls, where a search a month could take 16. Only tickets between the two
  airports asked for count. Cached per route and month for 12 hours; at most 500
  calls a day of our own (Travelpayouts allows 600 a minute); after a 429 nothing is
  sent until `X-Rate-Limit-Reset` (or a minute). Errors aren't cached.
- `POST https://api.travelpayouts.com/graphql/v1/query` (`prices_one_way`): where the
  changes are, asked once per route and month only when every ticket found has stops.
  Cached for 12 hours (an error for 1 hour); counts towards the 500 calls a day.
- `POST https://api.travelpayouts.com/links/v1/create` (`trs`, `marker`,
  `shorten: false`, one link with `sub_id: "sfp-flight"`): the partner link, cached
  per route, date and adults for 24 hours, at most 60 calls a minute (the limit is
  100 per marker).

## Things to do (Klook)

Each stop card links "Things to do in <place> on Klook", with our affiliate id
`aid=111906` on every link (always `www.klook.com`, never `s.klook.com`), in a new tab
with `rel="sponsored noopener noreferrer"` and the "Affiliate" tag. A place listed in `data/klook-destinations.json`
goes to its destination page (`/destination/c7-phuket/1-things-to-do/` for a Klook city,
`p…` for a Klook place); any other goes to Klook's search for its name. The ids come
from klook.com addresses found by web search (each entry keeps its `sourceUrl`) and are
never guessed. Gili Trawangan, Meno and Air share the Gili Islands page, and their link
says so ("Things to do in the Gili Islands on Klook"). A region still to be split (an older link with Palawan) has no row. Links
only: the app loads no Klook widget or script and stores no Klook content.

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

The AI is on Cloudflare Workers AI (`src/lib/ai/workers-ai.ts`): gpt-oss-20b for routes, which
gpt-oss-120b took too long over, and gpt-oss-120b for trips in words. It is asked through the
Worker's `AI` binding, so it needs no key. A request may take 12 seconds, a second try
included (10 for the words on trip ideas); after 3 the page says "Finding ideas for you…".

**Travel advice.** `src/data/held-back.json` is the one list of places in areas the FCDO advises
against all travel, or all but essential travel, to, with GOV.UK's wording and the day it was
checked. They are never sent to the AI, are dropped from its reply (as stops and in its text), and
have no tags, so our own routes and ideas can't use them either. When the advice changes, edit the
file and its `checked` date: AI answers kept from before then are no longer used. Nothing checks
GOV.UK by itself. Nor are they among the chips or the map's places to add. People can still search
for them and add them: they then carry a warning with a link to the country's GOV.UK page, in the
search, the list of places, the trip card, the hotels page and a shared trip.

An island may itself be outside such an area while its boats leave from inside one. `src/lib/piers.ts`
has the mainland piers for Koh Chang, Koh Mak and Koh Kood, with where each position is from and how
far it is from the Thailand–Cambodia land border (Natural Earth). Laem Sok, the pier for Koh Kood and
for some boats to Koh Mak, is 15.9 km from it, inside GOV.UK's 20 km: those two islands' trip cards,
leg cards to and from the mainland, and shared trips say so. They are still suggested as before.

**Order.** Every route's stops, the AI's and ours, are put in the shortest order in a straight line,
finishing an island before leaving it (`src/lib/suggest/route-order.ts`). The distance rule: a route
is dropped if any stop is more than 700 km from every other stop on it.

**Near stops.** Two stops within 20 km of each other in a straight line, on the same land and with
no boat between them, are one stay, as are a city and an area in it (`src/lib/suggest/near-stops.ts`).
Two full areas, each with 50 hotels or more and tags of its own, stay two stops however near they
are: Seminyak and Uluwatu, Cebu City and Mactan.
The one with more hotels is kept, with the nights of both, except that a beach place goes before a
city, unless the city meets more of the chosen interests. A stay of 4 nights or more in a city moves
to the beach place with most hotels within 20 km of it, if the list has one, by the same exception;
where one is a stop already, it takes the longer of the two stays instead.
The Gili Islands stay separate: a boat runs between them.

After that an AI route is dropped if it has fewer stops than the pace needs, or a stop with more than
half the nights (rounded up, so that two stops can share an odd number). If none is left, ours is shown.

**What a card may say** (`src/lib/suggest/interest-tags.ts`). A chip must name an interest that one
of the stops is tagged for; island hopping needs stops on two islands. A title or summary naming an
interest that no stop is tagged for, a place that is no longer a stop, or the weather is replaced
with our own. We have no weather data, so the AI isn't asked for it.

When the AI fails, takes longer, is resting or a limit is reached, the visitor gets one route
from our own list instead (`src/lib/suggest/fallback.ts`), labelled as ours, with "Try AI ideas
again". It uses only places with tags and with hotels. It starts from the strongest place, the one
meeting most of the chosen interests and then with most hotels, and adds stops outward from it,
counting each interest once and keeping them near each other. Where tags can't tell which place a
country is best known for, our own list `BEST_KNOWN` in that file does: a beach route in the
Philippines has Boracay or El Nido, and so on by country and interest, as far as the number of stops
and the distance rule allow. Each place on it must be tagged for the interest. It sets the number of stops by the pace, and gives the leg cards' rough guides, never a time. Island hopping is met by
stops on two islands or more; there is no data for Budget and Luxury, so the route says they
aren't matched. It counts towards none of the limits below and isn't cached. Neurons are still
counted: a request that timed out may have used them. Where our list has fewer than two places
(Singapore, Brunei, Timor-Leste, Myanmar), and for "Show different ideas", the page says so
instead.

Optional: `AI_PROVIDER` (default
`workers-ai`) and `SUGGEST_DAILY_CAP` (AI calls a day for everyone, default 200). Each
address may ask the AI 5 times a minute and 30 a day; answers already kept, or from our own data,
don't count. All ideas requests, AI or not, are limited to 60 a minute.

Cloudflare gives an account 10,000 Neurons a day, for everything in it, starting again at
00:00 UTC ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)). In
the trials of 28 and 29 Dec 2026 a country request used about 73 (gpt-oss-20b) and a trip in words
about 73 (two calls): some 137 a day of either. Each reply's log line, "Workers AI reply", has its Neurons and
the day's total so far. Once fewer than 200 are left by our own count, or Cloudflare says they
are used up (error 3036), nothing more is asked until the reset and visitors get a route from our
list, or "Ideas are resting until tomorrow"; answers already kept are still given. Our count leaves out anything
else in the account that uses Workers AI. On Workers Paid, use past the allocation is billed;
our own count still stops at the free amount.

Locally there are no ideas by default. With `AI_PROVIDER=workers-ai` in `.env.local`,
`npm run dev:cloudflare` uses the real Workers AI, and so the day's Neurons; it then needs a
Cloudflare sign-in (`npx cf auth login`) to start. `npm run dev` can only use Gemini.

**Gemini** is still there (`src/lib/ai/gemini.ts`), called only with `AI_PROVIDER=gemini` and a
`GEMINI_API_KEY` (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`). Google's terms allow only its
paid tier for apps offered to people in the EEA, UK or Switzerland, and on the free tier it may
use the prompts to improve its products: before using it on the live site, change the privacy
notice and the line in the search box. On a 429 the server waits (as long as Google asks, at
most 10 seconds, else 4) and asks once more; not when the day's quota is used.

To add another provider, write a file like these that implements `AiProvider` and list it in
`src/lib/ai/index.ts`.

A trip described in words is sent as typed (the search box says so); the prompts of the
country flow hold nothing personal.

## Describe your trip in words

A description in the search box ("two quiet weeks near Siargao"), or text no place
matches, offers "✨ Get ideas". `POST /api/ideas` then answers in two steps
(`src/lib/suggest/understand.ts` and `ideas.ts`), neither of which depends on the AI:

1. `{ text }`, at most 200 characters, returns what was understood: places, country,
   length, month and interests, shown as chips to correct. Our own lists read it first; the AI
   is asked only when they find nothing. Its reply is checked: a place counts only if it is named
   in the text and is ours; one that fits several places is asked about; others are "Not covered
   yet".
2. Those chips, as our own ids and choices, return 3 to 6 places, chosen by their approved tags
   (`select.ts`): the same island first, then by interests met, then by distance. With `quick` they
   come at once, each "Known for" its tags. When that answer says `more`, the page asks again
   without `quick` and, in place, swaps in the AI's few words on each and any direct flights found
   by recent Aviasales searches. The AI has 10 seconds; if its words don't come, "Known for" stays
   and nothing is said. It can't add, drop or move a place, and words that go beyond the place's
   tags, make a detailed claim or give prices, times or distances are dropped. The traveller's
   words never reach this prompt. Distances and how to get there come from our own data.

Both steps share the country flow's AI limits and its 24-hour cache; an answer without the AI's
words is kept 10 minutes, or not at all when a limit stopped it. The words are never logged, and only a
SHA-256 fingerprint of them is stored.
