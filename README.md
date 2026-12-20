# Island Hopper (working title)

Mobile-first island-hopping trip planner for Southeast Asia. So far: pick dates and
search for places at `/`, then adjust the route, order and nights on a map at `/trip`.

The trip lives only in the URL, so a refresh keeps it:
`/trip?start=2027-11-03&end=2027-11-17&stops=agoda-9395:5,koh-lanta:5,area-ubud:4`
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
