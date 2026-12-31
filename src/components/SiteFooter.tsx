import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/site-address";
import { FeedbackButton } from "./FeedbackButton";
import { PRIVACY } from "./PrivacyLink";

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
 * `width` is the page content's own, so that both are centred in the same column.
 */
export const SiteFooter = ({ className = "", width = "max-w-xl" }: { className?: string; width?: string }) => (
  <footer className={`shrink-0 border-t border-line bg-section text-center text-[13px] text-body ${className}`}>
    <div className={`@container mx-auto w-full ${width}`}>
      <div className="px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] @3xl:text-sm">
        <div className="flex flex-wrap items-center justify-center gap-x-5">
          <p className="flex items-center gap-x-1">
            Made by James of
            <Out href="https://www.youtube.com/@searchingparadise" strong>
              Searching Paradise
            </Out>
          </p>
          <Out href="https://searchingparadise.com">searchingparadise.com</Out>
          <ul className="flex flex-wrap items-center justify-center gap-x-3 @3xl:gap-x-5">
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
        <p className="mt-1 text-xs text-balance">{AFFILIATE_FOOTNOTE} © 2027 Search for Paradise</p>
      </div>
    </div>
  </footer>
);
