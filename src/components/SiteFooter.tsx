import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/site-address";
import { FeedbackButton } from "./FeedbackButton";
import { PRIVACY } from "./PrivacyLink";
import { SiteLogo } from "./SiteLogo";

/** 44px to tap; underlined only under the pointer or the keyboard's focus. */
const LINK =
  "inline-flex min-h-11 cursor-pointer items-center rounded decoration-accent decoration-2 underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-brand";

const Out = ({ href, strong = false, children }: { href: string; strong?: boolean; children: string }) => (
  <a href={href} target="_blank" rel="noopener" className={`${LINK} ${strong ? "font-semibold text-heading" : ""}`}>
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

export const AFFILIATE_FOOTNOTE = "Some links are affiliate links: we may earn a commission at no extra cost to you.";

/**
 * On every page: across it, or at the end of the side panel where the map fills the screen.
 * It stacks when what it is in is narrow, whatever the screen.
 */
export const SiteFooter = ({ className = "" }: { className?: string }) => (
  <footer className={`@container shrink-0 border-t border-line bg-section text-sm text-body ${className}`}>
    <div className="mx-auto max-w-6xl px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="@4xl:flex @4xl:items-center @4xl:justify-between @4xl:gap-8">
        <div className="@xl:flex @xl:items-center @xl:gap-5">
          <SiteLogo small />
          <div className="flex flex-wrap items-center gap-x-4">
            <p className="flex flex-wrap items-center gap-x-1">
              Made by James &amp; Rej of
              <Out href="https://www.youtube.com/@searchingparadise" strong>
                Searching Paradise
              </Out>
            </p>
            <Out href="https://searchingparadise.com">searchingparadise.com</Out>
          </div>
        </div>
        <ul className="flex flex-wrap items-center gap-x-5">
          <li>
            <Link href={PRIVACY} prefetch={false} className={LINK}>
              Privacy
            </Link>
          </li>
          <li>
            <Link href={`${PRIVACY}#credits`} prefetch={false} className={LINK}>
              Credits
            </Link>
          </li>
          <li>
            <FeedbackButton className={LINK} />
          </li>
          <li>
            <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
              {CONTACT_EMAIL}
            </a>
          </li>
        </ul>
      </div>
      <p className="mt-2 text-xs">{AFFILIATE_FOOTNOTE} © 2027 Search for Paradise</p>
    </div>
  </footer>
);
