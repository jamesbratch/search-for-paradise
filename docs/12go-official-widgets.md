# 12Go official tools (from the affiliate dashboard)

Copied by hand from https://agent.12go.asia on 30 December 2026. Affiliate ID: 17995494.
12Go support (30 Dec 2026): use only these dashboard tools as provided; no automated or
background requests to the Timetable Service; don't store 12Go data.

## 1. Deep links (dashboard: Integration > Links)

The dashboard states: "Any link from 12Go becomes an affiliate link - just put /?z=17995494
... in the end of the link". Its own examples:

- https://12go.asia/?z=17995494
- https://12go.asia/en/travel/bangkok/phuket?date=2027-01-07&z=17995494

So a route link is:

    https://12go.asia/en/travel/{origin}/{destination}?date=YYYY-MM-DD&z=17995494&sub_id=sfp-deeplink

`sub_id` allows a-z A-Z 0-9 and hyphens, up to 255 characters.

The dashboard also has a "Deep links" constructor (enter origin and destination, pick
transport, language and sub_id). Links made there by hand are official links.

## 2. Search form (dashboard: Integration > Search form)

Generated with: language English, sub_id sfp-form, domain default (12go.asia), target default
(new window), currency default (auto), and the constructor's "Origin default empty" and
"Destination default empty" options ticked, so the form opens with empty Origin and
Destination fields instead of a sample route (Bangkok to Chiang Mai). Exact code
(updated 30 Dec 2026, replaces the earlier version):

```html
<script src="//cdn0.trainbusferry.com/tools/form/en/?id=17995494&domain=12go.asia" data-one2go="17995494" data-color="default" data-language="en" data-width="250" data-height="320" data-border="1" data-origin-empty=true data-destination-empty=true data-sub_id="sfp-form" data-domain="12go.asia"></script><div id="powered">Powered by <a href="https://12go.asia/?z=17995494&sub_id=sfp-form">12Go system</a></div>
```

The constructor has no date option: the form's date field always opens on its own default.

Dashboard notes:
- "Insert the code ... into your website HTML between <BODY> and </BODY> tags."
- "Powered by 12Go system link is mandatory."
- Width can be stretched to 100% to adapt to mobile; the constructor shows this option.
- Prefilled origin/destination are set in the constructor and use 12Go's own place IDs.
  We don't store those, so the form is embedded without prefill.

## 3. Timetable

The dashboard's "Timetable integration" is a PHP library (timetable.php, get12GoTimetable())
that runs on the partner's own server and calls 12Go's Timetable Service. Our site runs on
Cloudflare Workers (no PHP) and must make no server-side requests to 12Go, so it is not used.

The "City Widget" and "Country Widget" generators make one embed per city or country chosen
in the dashboard. Not used for now.
