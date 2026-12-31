import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { LINK_MINUTES, SESSION_DAYS } from "@/lib/accounts/limits";
import { CONTACT_EMAIL } from "@/lib/site-address";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Search for Paradise knows about you, and what you can do about it",
};

/** The day this text went live: change it with the text. */
const UPDATED = "30 December 2026";

const Section = ({ title, id, children }: { title: string; id?: string; children: ReactNode }) => (
  <section id={id} className="mt-8 space-y-3">
    <h2 className="text-lg font-semibold">{title}</h2>
    {children}
  </section>
);

/** One "name: what" line each. */
const List = ({ items }: { items: [string, ReactNode][] }) => (
  <ul className="list-disc space-y-2 pl-5">
    {items.map(([name, text]) => (
      <li key={name}>
        <strong>{name}:</strong> {text}
      </li>
    ))}
  </ul>
);

const Mail = ({ to }: { to: string }) => (
  <a href={`mailto:${to}`} className="text-brand underline">
    {to}
  </a>
);

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-brand underline">
    {children}
  </a>
);

export default function PrivacyPage() {
  return (
    <>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-2 pb-12 leading-7">
        <SiteHeader />
        <Link href="/" prefetch={false} className="-ml-2 flex h-11 w-fit items-center px-2 font-medium text-brand">
          <span aria-hidden="true">‹&nbsp;</span>Home
        </Link>
        <h1 className="text-2xl font-semibold">Privacy</h1>
        <p className="mt-1 text-sm text-body">Last updated: {UPDATED}</p>
        <p className="mt-4">
          You can plan a trip without an account. If you sign in, we keep your email address and the trips you save. We don’t
          sell your data or show adverts.
        </p>
        <p className="mt-3">
          We use analytics without cookies, and they don’t tell us who you are. Cloudflare Web Analytics measures visits: the page
          (without your trip’s dates and places), the site you came from, your country, device and browser, and how fast the page
          loaded. We also keep daily totals of a few actions: trips created, saved and shared, places added, and links followed to
          Agoda, 12Go, Klook and Aviasales. A total is only a number.
        </p>

        <Section title="Who we are">
          <p>
            Search for Paradise is run by James Bratch in Jersey, Channel Islands, who is responsible for your data (the “controller”).
            Contact: <Mail to={CONTACT_EMAIL} />.
          </p>
        </Section>

        <Section title="What we keep, and for how long">
          <List
            items={[
              ["Your email address", "until you delete your account."],
              ["Your saved trips", "their names, places, dates, number of travellers, currency and share links, until you delete the trip or your account."],
              [
                "Your Google ID number",
                "only if you sign in with Google, to recognise you next time, until you delete your account. We ask Google for your email address, not your name or picture.",
              ],
              ["Your sign-in", `a random code and its dates, for ${SESSION_DAYS} days or until you sign out.`],
              ["Sign-in links and codes", `the email address, a scrambled copy of the link’s and the email’s codes, and how many wrong codes were typed, for ${LINK_MINUTES} minutes; cleared soon after.`],
              [
                "Server logs",
                "your IP address, approximate location worked out from it, browser type and the pages you opened, for up to 7 days. They help us fix faults and stop abuse. The dates and places in a trip’s address are left out.",
              ],
              [
                "Feedback you send",
                "your message, rating, the page you were on, your browser type and, if you give it, your email address, for 12 months. Resend emails it to us.",
              ],
              [
                "Limits on use",
                "your IP address if you ask for AI ideas or enter a wrong site password or sign-in code, for up to 2 days. We also count sign-in emails sent to an address, and wrong codes typed for it, under a scrambled version of it, for up to 2 days.",
              ],
            ]}
          />
          <p>
            Our database is in the European Union. After you delete something, it stays in the database’s backups for up to 7 days,
            then it is gone. Emails we have sent you stay with Resend, our email service, for 30 days.
          </p>
          <p>
            Anyone with a share link can see that trip’s name, route and dates, but not who you are. You can stop sharing at any time.
          </p>
        </Section>

        <Section title="Why we are allowed to">
          <List
            items={[
              [
                "To give you what you ask for (contract)",
                "your account, sign-in emails, saved trips, share links, prices and trip ideas. An account needs an email address; without one you can still plan trips.",
              ],
              ["To keep the site safe, working and improving (legitimate interests)", "server logs, limits on use and feedback you send."],
              ["To see how the site is used (legitimate interests)", "cookie-free measurement of visits by Cloudflare Web Analytics, and daily totals of a few actions."],
              ["To show maps and hotel pictures (legitimate interests)", "your browser loads them from the companies below."],
            ]}
          />
          <p>We don’t make automated decisions that have legal or similarly serious effects on you.</p>
        </Section>

        <Section title="Who else gets data">
          <p>These companies work for us:</p>
          <List
            items={[
              ["Cloudflare", "runs the site, its database and its logs, and passes on email you send us."],
              ["Resend", "sends the sign-in email, so it gets your email address, the link and the code."],
              [
                "Cloudflare Workers AI",
                "gets what you type when you describe a trip, or the options you choose, to suggest places. Not your email address, account or IP address. It runs on Cloudflare; it doesn’t keep or train on what you type.",
              ],
              ["openrouteservice", "gets the positions of places on a route, to work out drive times. Nothing about you."],
            ]}
          />
          <p>These get data from your own browser, including your IP address, and decide for themselves how to use it:</p>
          <List
            items={[
              ["Google", "if you choose “Continue with Google”. It then knows you use this site."],
              ["OpenFreeMap", "when you see a map, it sends the map pictures."],
              ["Agoda", "when you see hotels, it sends their photos."],
              ["12Go", "when you open its search form on a route, which loads from 12Go in your browser."],
              ["Agoda, 12Go, Aviasales (through Travelpayouts) and Klook", "when you follow a link to them. The link can hold your dates, places and number of travellers, and a code that says you came from us, so we may earn a commission. It never holds your email address."],
            ]}
          />
          <p>
            For prices, our server also asks Agoda and Travelpayouts about hotels or airports, dates and, for hotels, the number of
            adults. It doesn’t tell them who is asking.
          </p>
          <p>Our server doesn’t ask 12Go for anything, and we don’t store any 12Go data.</p>
        </Section>

        <Section title="Data that goes abroad">
          <p>
            Our database is in the EU, but some of these companies are in, or use, other countries, including the United States.
            Resend keeps its records there. Where a country’s law doesn’t protect data as Jersey’s does, we rely on the
            safeguards in these companies’ data processing terms, such as standard contractual clauses. Ask us for details.
          </p>
        </Section>

        <Section title="Cookies">
          <p>
            We set one cookie, when you sign in, to keep you signed in for {SESSION_DAYS} days. Signing in with Google also needs
            a cookie that lasts a few minutes. Neither tracks you, and the site can’t sign you in without them, so we don’t ask for
            consent. If you don’t sign in, we set none.
          </p>
          <p>
            Partner sites, such as Agoda and 12Go, set their own cookies once you click through to them. Their own privacy and
            cookie notices apply there.
          </p>
        </Section>

        <Section title="Your rights">
          <p>
            You can ask for a copy of your data, have it corrected or deleted, move it elsewhere, limit how we use it, or object to
            our using it for legitimate interests. To delete everything at once, use “Delete account” in{" "}
            <Link href="/trips" prefetch={false} className="text-brand underline">
              My trips
            </Link>
            . For anything else, email <Mail to={CONTACT_EMAIL} />. It’s free, and we answer within four weeks.
          </p>
          <p>You can also complain to the data protection authority where you live.</p>
        </Section>

        <Section title="Changes">
          <p>If this notice changes, we update this page and the date at the top. If a change matters to people with an account, we email them first.</p>
        </Section>

        <Section title="Credits" id="credits">
          <p>
            Island names and positions from <Out href="https://www.geonames.org/">GeoNames</Out>,{" "}
            <Out href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>, with changes.
          </p>
        </Section>
      </main>
      <SiteFooter width="max-w-2xl" />
    </>
  );
}
