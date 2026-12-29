# Cloudflare migration plan

> **Update, 25 December 2026:** built and ready to deploy; steps in `docs/cloudflare-deploy.md`. One
> change from this plan: the preview is protected by a password in the Worker, not Cloudflare Access.

Status: plan only, 24 December 2026. Nothing has been deployed and no app code has changed.

"Tested" below means tried in throwaway copies of the repo on a Mac, in Cloudflare's local
Workers runtime, with no API keys. Nothing was tested on Cloudflare itself, or in a browser.

## Decisions

| Question | Recommendation |
| --- | --- |
| Adapter | vinext. Keep OpenNext as the fallback |
| Worker size | Not a constraint: 3.5 MiB against a 64 MiB limit on both plans |
| Plan | Free for the private preview; Workers Paid ($5 a month) before public launch |
| Hotel data | One small file per place in a **private R2 bucket**, read only by the Worker |
| Shared state (12Go names, block gate, daily caps, caches) | A SQLite Durable Object |
| Per-visitor rate limits | Workers Rate Limiting binding |
| Private access | Cloudflare Access on every Worker, switched on before the first deploy |
| Biggest unknown | Whether 12Go answers requests from Cloudflare's addresses |

## 1. Adapter: vinext or OpenNext

Cloudflare recommends vinext for Next.js on Workers and describes the OpenNext guide as being for
maintaining existing OpenNext apps [1][2]. vinext's own FAQ is more cautious: it calls OpenNext
"the safer choice" if you need a mature, well-tested option [3]. Cloudflare's page still says
vinext is in beta [1], although npm has it at 1.4.9.

| What this app uses | vinext 1.4.9 | OpenNext 1.21.2 |
| --- | --- | --- |
| Next.js 16.5.3 | Targets 16.x [3] | All 16.x versions [4]; needs 16.5.2 or later on 16.5 [5] |
| Build | Tested: builds | Tested: builds with the two flags below off |
| `/`, `/suggest`, `/trip`, `/trip/hotels` | Tested: 200 | Tested: 200 |
| `/api/places`, `/api/places/nearby` | Tested: work | Tested: work |
| `/api/hotels` | Runs, but returns no hotels (section 4) | Same |
| `/api/timetable` | Loads; tested only with a leg that never contacts 12Go | Same |
| `/api/prices`, `/api/flights`, `/api/suggest` | Not tested: need keys | Not tested: need keys |
| `/embed/12go-form` | Tested: 200, and 400 for bad input (a 404 since 29 Dec 2026, unless `TWELVE_GO_FORM` is on) | Same |
| MapLibre | Runs in the browser, so neither adapter should affect it. Check in a browser | Same |
| Tailwind through `turbopack.rules` | Rules are ignored; `vinext init` adds a PostCSS config instead | Works, as it uses `next build` |
| Cron and Durable Objects | Custom entry file that wraps vinext's handler | Also needs a custom entry file |

**The two flags.** `next.config.ts` turns on `cacheComponents` and `partialPrefetching`. Neither
adapter fully supports them:

- vinext says full `cacheComponents` behaviour "is still incomplete" [3]. Our pages did load with
  the flags on.
- With OpenNext 1.20.20, another project reported requests hanging and returning 500 until both were
  off [6]. We have not retested that on 1.21.2.

The app never uses `"use cache"`, so turn both off for the first deployment. The cost is that pages
lose their prerendered shell.

**Why vinext:** it is Cloudflare's recommended route, its bundle is half the size, and `next dev` and
`next build` keep working alongside it. That also makes switching to OpenNext cheap. Switch if the
browser checks in step 3 find a vinext bug we can't work around.

## 2. Worker size

**The 3 MiB compressed limit no longer applies.** The limit is now 64 MiB uncompressed on both the
Free and Paid plans, with no compressed limit [7].

| Build | Uncompressed | Gzipped |
| --- | --- | --- |
| vinext | 3.5 MiB | 0.9 MiB |
| OpenNext | 7.0 MiB | 1.4 MiB |

Both include the places, areas, airports, Klook and 12Go name files, but not `data/hotels`. Size is
no reason to pay.

Startup must finish within 1 second [7]. OpenNext's startup used 71 ms of CPU on the Mac. vinext's was
not measured. The first real upload gives the true figure.

## 3. CPU time

The Free plan allows 10 ms of CPU per request; Paid defaults to 30 seconds [7]. Waiting for Agoda,
Gemini, 12Go or storage does not count [7]. Cloudflare allows occasional overruns, but stops a
Worker that exceeds the limit consistently [7].

These are elapsed times on a Mac. Cloudflare's CPUs will differ, so use them to compare routes and
not as proof that a route fits.

| Work | Mac time | Risk on Free |
| --- | --- | --- |
| Trip page, warm (whole request, vinext / OpenNext) | 3.2 / 3.6 ms, of which about 2 ms is local overhead | Low to medium |
| First page after the server started | 47 / 82 ms | **High**: a new instance may exceed 10 ms |
| `/api/hotels`, Bali (4,819 hotels, 1.3 MB) | 4.8 ms | **High** as written; removed by section 4 |
| `/api/hotels`, Kuala Lumpur (3,067 hotels) | 3.1 ms | Medium as written; removed by section 4 |
| Timetable parsing, 5 KB sample | 0.05 ms warm, 1.7 ms first time | Low |
| Timetable parsing, 900 KB page (near our 1 MB cap) | 4.8 ms | **High**, more so if one leg tries several names |
| `/api/suggest`, choosing candidate places | 0.1 ms | Low. Prompt, Gemini client and reply checks not measured |

**Measuring before paying:**

1. Profile the heavy routes locally with DevTools [8].
2. Deploy to the Free plan behind Access. Request each route about 50 times, including after idle
   periods, and use Bali and a leg with many routes.
3. Read CPU time per request in Workers Logs, and look for `Exceeded CPU limit` (error 1102) in the
   Worker's metrics [7]. Timers inside our code won't work: they don't advance during computation
   on Cloudflare [8].
4. **Pay if** any normal route has a 95th percentile above 7 ms, or if error 1102 appears at all.

Expect to pay. First requests are the likeliest to fail, and low traffic means more of them. After
upgrading, redeploy: versions deployed before the upgrade can keep the old limit [7].

## 4. Storage

| Data today | Where it goes | Why |
| --- | --- | --- |
| `data/hotels` (1,177 files, 21.7 MB) | Private R2 bucket, one file per place | See below |
| Places, areas, airports, Klook, `12go-names.json` | Stay in the bundle | About 240 KB in total, and needed by most requests |
| `12go-names-learned.json` | Durable Object | Written while running; must be shared |
| Block gate | Durable Object | One block must stop every server at once |
| Timetable cache (24 h), 12Go request limits, lookup queue | Same Durable Object | Keeps "ask once a day per leg" true everywhere |
| Suggestion cache (24 h), flight prices (12 h), partner links (24 h) | Second instance of the Durable Object | Protects paid or capped APIs |
| Agoda price cache (15 min) | Stays in memory | Short-lived; a miss costs one more Agoda call |

**Hotels.** Agoda's licence means the hotel files must not be publicly downloadable. They go in a
private R2 bucket that only the Worker can read, through a binding.

| | Private R2 bucket (chosen) | Worker-only static assets |
| --- | --- | --- |
| Default | Private: no public address unless someone turns one on [23] | Public: assets have a URL unless the Worker blocks it |
| If we make a mistake | Hotels fail to load | The whole data set could be downloaded |
| Updating hotels | Upload files; no redeploy | Redeploy the app |
| Extra setup | Turn on R2; one upload step | None |
| Cost | $0: 22 MB of 10 GB, and 10 million reads a month free [10] | $0 |

R2 wins because its mistakes are safe ones. Assets would depend on one routing rule staying right
through every adapter and config change. KV is also private, but uploading a full set could exceed
the Free plan's 1,000 writes a day [12].

- A script writes one file per place with the final list (at most 500 hotels, up to about 140 KB) and
  the area rules already applied. The Worker passes it on without parsing it, which removes the CPU
  cost. There are fewer than 900 files.
- Never turn on the bucket's `r2.dev` address or connect a domain to it.
- `/api/hotels` must still send visitors the hotels for the place they are viewing. It gets a
  per-visitor rate limit, which it lacks today, to slow bulk copying.
- `data/hotels` is also in the GitHub repo. The repo is private and must stay private while those
  files, or commits containing them, are in it.

**This must be fixed first.** Without the files on disk, `/api/hotels` returned an empty list with
status 200 in both test builds. The code treats a missing file as "a small place with no hotels", so
every place would look empty with no error logged.

**Why a Durable Object for shared state.** KV changes can take 60 seconds or more to reach other
locations [13], so other servers could keep contacting 12Go after a block. D1 would be consistent,
but a Durable Object also handles requests one at a time, which suits counters and avoiding duplicate
lookups. The Free plan includes SQLite Durable Objects with 100,000 requests and 100,000 rows written
a day [14].

**Rate limits**

| Limit | Mechanism |
| --- | --- |
| Per visitor per minute (prices 30, flights 60, timetable 60, hotels 60, suggestions 5) | Rate Limiting binding |
| Per visitor per day (suggestions 30) | Durable Object |
| Everyone (200 AI calls and 500 flight calls a day; 12Go 30 and partner links 60 a minute) | Durable Object |

The binding supports only 10 or 60 second periods, and counts separately and approximately in each
Cloudflare location [15]. That is fine for slowing abuse, but not for caps that protect money. Its
page doesn't state Free plan availability; confirm at the first deploy, or use the Durable Object.

## 5. Code that must change

Beyond storage, three things that work on one Node server break or weaken on Workers:

1. **Sharing a request in progress.** The timetable, flight and suggestion services let a second
   visitor wait on the first visitor's request. Workers forbids using one request's network
   activity from another [16]. Inside a Durable Object it is allowed, so these services now run there.
2. **Work after the response.** `/api/timetable` starts background name lookups without waiting.
   Workers allows about 30 seconds after the response [7], but 12Go can take over 90. They now run
   in the Durable Object, which an unfinished request keeps alive for up to 15 minutes [24].
3. **Visitor addresses.** The rate limits trust the first `x-forwarded-for` entry. Cloudflare adds to
   that header instead of replacing it [17], so a visitor could fake an address and avoid the
   limits. Use `cf-connecting-ip`.

`next dev` should keep using local files and memory, behind the same interface as the Durable Object.

## 6. Secrets

Store these as Worker secrets: `AGODA_SITE_ID`, `AGODA_API_KEY`, `GEMINI_API_KEY`,
`TRAVELPAYOUTS_TOKEN`, `TRAVELPAYOUTS_MARKER`, `TRAVELPAYOUTS_TRS`.

- `AGODA_SITE_ID` and the marker appear in public links, so they aren't truly secret, but keeping
  the set together is simpler.
- Plain settings: `AI_PROVIDER`, `GEMINI_MODEL`, `SUGGEST_DAILY_CAP`.
- `NEXT_PUBLIC_MAP_STYLE_URL` is fixed at build time, so set it where the build runs.
- The code can keep reading `process.env`: Workers fills it from secrets [18].
- Locally, `npm run dev:cloudflare` passes on values from `.env.local` only for names declared in
  `cloudflare.config.ts`. A build doesn't declare them, so check each keyed feature after deploying.
- You enter the values in the dashboard. They never go in the repo, a chat or a config file.

## 7. Outbound requests

Workers have no fixed outbound address by default. A fixed IP allow-list therefore won't work without
buying dedicated egress. Cloudflare also adds a `CF-Worker` header naming the zone that owns the
Worker, so partners can identify the traffic [17].

**Agoda: medium risk.** Our HTTPS address works today, but the Lite API guide says to ask the account
manager about HTTPS [19]. We found no IP rule for this API, though other Agoda APIs do require
allow-listed addresses. Ask before launch (section 10). If blocked, the app falls back to "Check price on Agoda".

**12Go Timetable Service: highest risk.** 12Go uses AWS WAF on its travel pages. AWS offers a ready-made
rule that blocks hosting and cloud provider addresses [20]. We don't know whether 12Go uses it, or
whether it covers the Timetable Service. Local testing can't answer this, because it uses your home
address. Once deployed behind Access:

1. Request five known legs, one at a time, 30 seconds apart.
2. Record the status, response time, any `x-amzn-waf-action` header and the Cloudflare location.
3. Stop at the first 403, 429 or bot check. Don't retry or try to get around it.
4. If all is well, repeat the next day and once from a phone abroad or on a VPN, as Workers normally
   run near the visitor.

If blocked, ask 12Go's affiliate team to allow the Worker. Meanwhile, collect timetables gently from
your Mac, as the harvest script does now, and publish them with the app. Legs without one still show
the 12Go search form, which runs in the visitor's browser and is unaffected.

**Travelpayouts: low risk.** It uses a token, and we know of no address restriction. Check one flight leg.

**Gemini: low risk, one check.** Google limits Gemini by region, and Workers run near the visitor.
Test from the countries you expect visitors in.

## 8. Private access

Cloudflare Access checks visitors before the Worker runs, and can protect every Worker in the account,
including new ones [21]. Switch that on first, so the app is never public by accident.

- The Zero Trust Free plan includes up to 50 users [11]. Setup asks for payment details, but the
  Free plan isn't charged [22].
- Allow named email addresses only.
- Check that the 12Go form still loads: its sandboxed frame also has to pass Access.
- When a sign-in expires, background requests on an open page will fail until it is reloaded.

## 9. Background 12Go lookups

**Paused (28 Dec 2026)** until 12Go replies: see "Questions to send" in section 10.

**Update after Phase A:** visitors' own lookups finish inside the Durable Object, so launch doesn't need
this cron job. It remains an option for filling in names before anyone asks.

Use one Cron Trigger every 10 minutes. Each run takes one place from the queue, checks the block gate,
looks the place up and saves the result: at most 144 places a day.

| Limit | Free | Paid |
| --- | --- | --- |
| Cron Triggers per account | 5 | 1,000 |
| CPU per run | 10 ms | 30 s by default |
| Elapsed time per run | 15 min | 15 min |

Source: [7]. Elapsed time is ample. On Free, use the script's pair lookups and not the "all routes"
pages, which are large enough to risk the 10 ms limit. Leave the cron off until the 12Go test passes.

## 10. Order of work

Steps 2 to 4 are "Phase A": local work on the `cloudflare` branch, with nothing pushed or deployed.

| Step | Who | What | Done when |
| --- | --- | --- | --- |
| 1 | You | Dashboard items 1–4 below; send the Agoda and 12Go questions | Access covers all Workers |
| 2 | Claude | Per-place hotel files read from local R2, visitor address fix, no shared in-progress requests, storage interface | Checks pass; app unchanged under `next dev` |
| 3 | Claude, then you | Add vinext, turn off the two flags, test in a browser: maps, drag and drop, 12Go form, invalid trip links | You approve the local version |
| 4 | Claude | Durable Object, rate limits and cron (disabled), tested locally | Two sessions share one cap and one block |
| 5 | Claude, with your approval | Create the private R2 bucket, upload the hotel files, first deploy to Free, no secrets | A private window shows the Access sign-in |
| 6 | You | Add the secrets (item 5) | Prices, flights and suggestions work |
| 7 | Claude, with your approval | CPU measurements and the 12Go test | Results added to this document |
| 8 | You | Decide on Workers Paid; redeploy if upgrading | No error 1102 |
| 9 | Claude, with your approval | Import learned names, turn on the cron | Names are saved and survive a redeploy |
| 10 | You | Later: custom domain, privacy and cookie notice, remove Access | Public launch |

**In the Cloudflare dashboard:**

1. Create or sign in to the account and verify the email address.
2. Open Zero Trust, choose the Free plan and enter payment details.
3. In **Workers & Pages > Access**, protect all Workers, production and previews, and allow only your
   chosen email addresses.
4. Turn on R2 (Free allowance; it is a separate subscription [11]). Leave public access off.
5. After step 5 above, open the Worker's settings and add the secrets from section 6.
6. If upgrading, choose Workers Paid, then set a spending limit and an email alert.

**Questions to send:**

- **Agoda account manager:** Is HTTPS supported for `affiliateapi7643.agoda.com`? Is there an IP
  allow-list, given that our server's addresses will change?
- **12Go affiliate team:** May we call the Timetable Service from Cloudflare Workers, caching each
  route for a week? May we ask ahead of visitors, one route every 15 minutes, and look up your names
  for places the same way? What request rate is allowed? Can you allow our Worker if your firewall
  blocks it? Your traffic rules prohibit iframes: may we show your search form widget inside a frame
  of our own page?

  **Both background jobs are paused pending 12Go's reply (28 Dec 2026):** the timetable pre-fetch and
  the 15-minute place-name lookup are off in code. If 12Go agrees, add `TWELVE_GO_PREFETCH` and
  `TWELVE_GO_RESOLVER` to the Worker as Secrets, each set to `on`. Not paused: timetable requests a
  visitor starts, the name lookup that opening a leg can start, the one-week storage, and the
  openrouteservice road warm-up.

  **The search form is off too (29 Dec 2026):** leg cards link to 12Go instead, and nothing on the site
  frames it. If 12Go agrees to the frame, set `TWELVE_GO_FORM` to `on` in the same way.

  Why it matters (read 28 Dec 2026): the [Terms of Use](https://12go.asia/en/terms), 9.3, forbid
  without "express written consent" to "Use bots, scrapers, or similar automated tools to access,
  extract, or index any part of our Site or Services", and [robots.txt](https://12go.asia/robots.txt)
  has `Disallow: /*/timetable/*`. Neither mentions the affiliate Timetable Service. The affiliate
  agreement (in the affiliate dashboard) hasn't been checked.

## 11. Monthly cost

| | Free | Workers Paid |
| --- | --- | --- |
| Base price | $0 | $5 |
| Requests | 100,000 a day | 10 million a month, then $0.30 per million |
| CPU | 10 ms per request | 30 million ms a month, then $0.02 per million ms |
| Durable Object requests | 100,000 a day | 1 million a month, then $0.15 per million |
| Static files (scripts, styles) | $0 | $0 |
| R2 hotel storage and reads | $0 | $0 |
| Access, up to 50 users | $0 | $0 |

Sources: [9][10][11][14]. At an assumed 10 ms per request, the $5 covers about 3 million Worker requests a
month. Ten million would cost about $6.40, plus any Durable Object use above its allowance.

**Expected: $0 during the preview and $5 a month at launch.** A domain, Gemini usage and tax are extra.

## 12. Phase A results (24 December 2026)

Built with vinext on the `cloudflare` branch and run in Cloudflare's local runtime with mocked partners.
All routes work, and OpenNext wasn't needed. The bundle is 3.7 MB (1.0 MB compressed).

CPU per request on the development Mac, including the Durable Object and local storage simulation:

| Slowest five | CPU |
| --- | --- |
| Timetable, first request for a leg (900 KB page) | 16.4 ms |
| AI suggestions, new request | 9.7 ms |
| Flights, new request | 7.7 ms |
| Hotels, Bali | 3.6 ms |
| Trip page | 2.6 ms |

- The first three do nearly all their work in the Durable Object, and only once per 12 to 24 hours.
  Remembered answers take under 1 ms.
- **The first page after a Worker starts takes 40 to 50 ms**, over the Free plan's 10 ms. This is the main
  risk on Free; measure it at the first deploy. Cloudflare's machines may also be slower than this Mac.
- Agoda prices would have failed on every request: Workers rejects the `redirect: "error"` setting.
  Fixed.
- Still to check by hand: drag and drop, and the app on a phone.

## Sources

Read on 24 December 2026.

1. [Cloudflare: Next.js on Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/)
2. [Cloudflare: OpenNext adapter](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)
3. [vinext README](https://github.com/cloudflare/vinext) and [differences from Next.js](https://vinext.dev/docs/reference/differences)
4. [OpenNext for Cloudflare](https://opennext.js.org/cloudflare)
5. [OpenNext releases](https://github.com/opennextjs/opennextjs-cloudflare/releases)
6. [Report of Cache Components hanging on Workers](https://github.com/codifycli/default-plugin/pull/166)
7. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
8. [Profiling CPU usage](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/)
9. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
10. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
11. [Cloudflare changelog: activating Workers Paid, R2 and Zero Trust](https://developers.cloudflare.com/changelog/5/)
12. [KV pricing](https://developers.cloudflare.com/kv/platform/pricing/)
13. [How KV works](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
14. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
15. [Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
16. [Workers errors: I/O across requests](https://developers.cloudflare.com/workers/observability/errors/)
17. [Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/)
18. [Secrets in `process.env`](https://developers.cloudflare.com/changelog/post/2025-03-11-process-env-support/)
19. [Agoda Affiliate Lite API V2.0 (PDF)](https://partners.agoda.com/Content/Documents/AffiliateLiteApi/Affiliate_Lite_API_V2.0.pdf), seen only through search results
20. [AWS WAF IP reputation rules](https://docs.aws.amazon.com/waf/latest/developerguide/aws-managed-rule-groups-ip-rep.html), seen only through search results
21. [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
22. [Zero Trust setup](https://developers.cloudflare.com/cloudflare-one/setup/)
23. [R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)
24. [Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)
