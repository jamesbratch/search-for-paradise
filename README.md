# Island Hopper (working title)

Mobile-first Thailand island-hopping trip planner. So far: pick dates and islands
at `/`, then adjust the route, order and nights on a map at `/trip`.

The trip lives only in the URL, so a refresh keeps it:
`/trip?start=2026-11-03&end=2026-11-24&stops=phuket:5,koh-phi-phi:4,koh-lanta:6,koh-lipe:6`
(see `src/lib/trip-url.ts`). The suggested order is simply north to south, and the
line on the map shows route order, not a travel path.

```bash
npm install
npm run dev        # http://localhost:3000
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

`NEXT_PUBLIC_MAP_STYLE_URL` (optional) overrides the map style; see `.env.example`.

Catalogue entries in `src/data/destinations.json` carry provenance. Coordinates are
currently `unverified`.
