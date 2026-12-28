# Feedback

The Feedback button is at the top of every page (`src/components/SiteHeader.tsx`). Each message goes to
`POST /api/feedback`, which stores it in the accounts database (D1, table `feedback`) and emails it to
`hello@searchforparadise.com`. Replying to that email writes to the person, if they gave an address.

- **Kept**: the message, rating, page, browser type and, if given, email address. Never the IP address,
  the account, or what follows "?" in the page's address. A share link's page is stored as `/shared/…`.
- **For 12 months**: the cron run then deletes it. The emailed copies are ours to delete.
- **Limits**: 3 a minute per visitor; 200 a day from everyone; the first 30 in 24 hours are emailed
  (Resend's daily allowance is shared with sign-in links). The 30th email says so.
- A failed email is in the Worker's log as "Resend refused a feedback email"; the message is stored anyway.

To read them all: Cloudflare dashboard, D1, `search-for-paradise-accounts`, Console:

```sql
select created, rating, page_path, browser, email, message from feedback order by created desc;
```

What is kept is also in the privacy notice (`src/app/privacy/page.tsx`): change both together.
