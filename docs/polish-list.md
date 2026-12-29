# Polish list

Small jobs agreed on. Tick one when it is done.

- [ ] **Merge the two Phu Tho places** (`agoda-215124` and `agoda-669666`, "Phu Tho (Phu Tho)"), about
  30 km apart. Neither has a 12Go name: decide which one 12Go's `phu-tho` (links to Hanoi and
  Gia Lam) is when merging.
- [ ] **Split Puerto Galera** (`agoda-18874`) into White Beach and Sabang areas, with the "where to
  stay" work. Its hotels are in two groups, about 5 km west and 3 km east of the pin, which stays
  between them until then.
- [ ] **Consider Pak Chong as Khao Yai's transport point** (`agoda-17005`). The town is about 15 km from
  the pin, which stays where it is: the hotels are too spread out for one clear centre.
- [ ] **Note by the share button** in My trips (`src/components/MyTrips.tsx`): "People with this
  link see your latest changes". A share link shows the trip as last saved.
- [ ] **Flags on Windows** in My trips (`src/components/MyTrips.tsx`): Chrome and Edge there show "TH", as
  Windows has no flag emoji. Use small flag images, or country names where flag emoji aren't supported.

## Launch checklist

Before the preview password goes.

- [x] **AI allowed for UK and EU visitors.** Now Cloudflare Workers AI (December 2026), not Gemini's free tier.
- [ ] **JOIC registration** (James): register with the Jersey Office of the Information Commissioner.
- [ ] **Workers Paid**: D1 then keeps backups for 30 days, not 7. Change the privacy notice at the same time.
- [x] **Cloudflare Web Analytics and daily totals** (2026-12-29): the privacy notice's "no analytics" line now says so. See `docs/analytics.md`.
- [ ] 200 AI calls a day site-wide and 10k Neurons a day will be tight once viewers arrive; review before launch.

## Done

- [x] **Merge duplicate places** (2026-12-26): Pagadian City and Pagadian are now "Pagadian"
  (`agoda-512930`); Tanjong Malim (Perak) and (Selangor) are now "Tanjong Malim" (`agoda-212144`).
  Older trip links open the one that is left.
- [x] **"(rough guide)" once a card**, after the last rough line (2026-12-26).
- [x] **"Affiliate" tag on each partner link**, with one full sentence at the end of the route list (2026-12-26).
- [x] **Flight lines**: "usually" from three tickets on, "fastest" in place of wide time ranges (2026-12-26).
- [x] **Taller route list on phones**, shorter price ranges on leg cards, and the "now split" note in
  the Edit form (2026-12-26).
- [x] **Quiet 12Go link** on local trips under 30 km (2026-12-26).
