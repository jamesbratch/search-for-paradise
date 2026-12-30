import Link from "next/link";

export const PRIVACY = "/privacy";

/** In every page's footer. */
export const PrivacyLink = () => (
  <Link href={PRIVACY} prefetch={false} className="underline">
    Privacy
  </Link>
);

/** For pages that scroll; the trip and hotels pages have a footer of their own. */
export const SiteFooter = () => (
  <footer className="mt-auto pt-8 pb-4 text-sm text-slate-600">
    <PrivacyLink /> ·{" "}
    <Link href={`${PRIVACY}#credits`} prefetch={false} className="underline">
      Credits
    </Link>
  </footer>
);
