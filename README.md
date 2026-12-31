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

**Places picked by hand** (`scripts/picked-areas.json`, then `npm run build:picked-areas -- /path/to/agoda-hotels.csv`;
`build:places` leaves them alone) are smaller towns, beaches and islands. Each lists exactly the
hotels in its `hotelIds`, and no other area lists those. A stop with none (`noHotels`) says
"No hotels listed here. Nearest base: X" and links to X's hotels; it is never suggested. Their
approved tags are in `scripts/wave1-tags.json` (`npm run build:place-tags`). Positions given
as `pin` are from GeoNames. **Hidden towns** (`src/lib/hidden-towns.ts`) can be found and added
but are never suggested. **Day trips** (`src/data/day-trips.json`) have no nights: adding one adds
its base as a stop, and it is kept in the trip's link as `days=`. Each is at most about 55 km from
its base: farther ones are stops, if people do stay there, or left out. One without a position isn't
confirmed, so it is on no map. After adding places also run `build:airports`, `build:landmasses`
and `npm run cf:setup`.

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

## Look

The colours and font are Searching Paradise's, set once in `src/app/globals.css` (`bg-brand`, `text-body`…)
and repeated in `src/lib/brand.ts` for the maps. `src/lib/brand.test.ts` keeps the two the same, checks
every text and background pair against WCAG AA (4.5:1), and fails if a page uses a colour from outside
them, or if any is green. Deep blue is for buttons with white text and for link text. Light blue is an
accent only (the route line, places on offer, links' underlines) and pink marks what the traveller chose
(stops, selected chips): both take dark text, never white, and are never text. Open Sans is served by us
from `src/app/fonts` (OFL).

The home page is the form beside a map (above it on phones). It starts with the search box and the
popular places, blue pins on the map; tapping one adds it, and it turns pink with its number, as on the
trip page. "Not sure where to go?" links to `/suggest` for each country with enough places for route ideas
(`routeIdeaCountries`). The rest of the form comes with the first place, in its stead. `SiteFooter` is on every page, at the end
of the side panel where the map fills the screen.

## Getting between stops

Each pair of stops on `/trip` gets a leg card on the travel day. What it shows is one
object, `LegTransport` (`src/lib/leg-transport.ts`: tier, modes, road distance, drive time,
one 12Go search, and at most one of Aviasales' or Klook's), made from the facts in
`src/lib/legs.ts`. The first tier that fits:

- **flight**: usually flown (250 km or more with an airport at both ends, or a far airport,
  below). Aviasales leads; 12Go is one quieter line, "Ferry or bus instead? Search on 12Go".
- **road**: by the road's length, under 30 km "Local trip · usually tricycle, taxi or van",
  else "Usually bus or van", with "120 km by road · about 2 h 40 min without traffic" from
  openrouteservice (below), which knows no traffic. Until the length is known, a leg of 30 km
  or more in a straight line is a bus or van, as the road is longer still. A distance or time
  is never estimated.
- **boat**: no road goes all the way. "Usually by boat" (or "Boat + van"), never a drive time.

The card shows one line: how people usually go and how far it is, as "120 km by road" (a road leg gives
no distance until openrouteservice has answered) or "44 km in a straight line" (flights and boats). All else
is behind "Transport options" (a `<details>`): flight prices, the drive time, "This is a rough guide",
any warning, one sentence that the links are affiliate links, then the links and 12Go's form.

Road and boat legs have "Search this leg on 12Go", which opens 12Go's form on the card. Road legs also get one Klook link, a search
for private transfers, when an end is an airport town (its airport within 15 km) or one of
`MAJOR_HUBS` (`src/lib/traveller-places.ts`).

On a road leg under 30 km the
12Go link is quiet, plain text: few book a local ride ahead. The app never states ground or
sea times, prices or schedules.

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
- **12Go** (their answer of 30 December 2026): only the tools of their affiliate dashboard, as
  provided: the Timetable widget, the search form and deep links. **No automated or background
  request to 12Go from our server or scripts, and none of their data stored**: no timetables,
  prices, times or place names (`src/lib/twelve-go.test.ts` checks).
  - "Search this leg on 12Go" (on flight legs "Ferry or bus instead? Search on 12Go") is a button that
    opens 12Go's search form on the card (`src/components/TwelveGoSearch.tsx`). Its code is section 2 of
    `docs/12go-official-widgets.md` to the letter (`src/lib/twelve-go-form.ts`; a test compares them),
    and nothing of 12Go's loads before the tap. One form is open at a time: 12Go's script reads the date
    from the first form on the page.
  - The form opens with empty places and a date of its own. We never pass it ours: the card says above it
    "Travelling Sun 24 Jan 2027 from Moalboal to El Nido. Enter these places and set this date in the form
    below." With no form open, only the first sentence.
  - If the form doesn't load, the card links to `https://12go.asia/?z=17995494&sub_id=sfp-deeplink`. We
    never build a route's address or guess 12Go's name for a place.
  - `src/data/leg-links.json` holds route links made by hand in 12Go's dashboard, as
    `{ "from": "<place id>", "to": "<place id>", "url": "https://12go.asia/…" }`, one direction each and
    without a date. A leg with one shows that link, with `&date=YYYY-MM-DD` for its day, instead of the form.
- All 12Go links carry the affiliate id `z=17995494`, open in a new tab with
  `rel="sponsored noopener noreferrer"`. A leg card says once, above its links, that they are affiliate
  links; a stop card's Klook link has the "Affiliate" tag
  (`src/components/Affiliate.tsx`); and every page's footer has one sentence about them all.

## Road distances (openrouteservice)

`src/lib/roads/service.ts`, `GET /api/road?from=&to=`: the `driving-car` distance and drive
time of a road leg, asked for once its card is on screen. Never for island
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
  lower one across a border) is left out: the card says "83 km by road". It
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
  affiliate note above it. If the link can't be converted the button is hidden: never
  a plain Aviasales link.
- Flights lead on these legs: 12Go is one quieter line, "Ferry or bus instead? Search on 12Go".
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
`aid=151376` on every link (always `www.klook.com`, never `s.klook.com`), in a new tab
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
