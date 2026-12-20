# Island Hopper (working title)

Mobile-first Thailand island-hopping trip planner. So far: the data model, a
five-destination catalogue and a map.

```bash
npm install
npm run dev        # http://localhost:3000
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

`NEXT_PUBLIC_MAP_STYLE_URL` (optional) overrides the map style; see `.env.example`.

Catalogue entries in `src/data/destinations.json` carry provenance. Coordinates are
currently `unverified`.
