import Link from "next/link";

export const PRIVACY = "/privacy";

const LINK = "underline decoration-accent decoration-2 underline-offset-4";

/** In every page's footer. */
export const PrivacyLink = () => (
  <Link href={PRIVACY} prefetch={false} className={LINK}>
    Privacy
  </Link>
);

/** For pages that scroll; the trip and hotels pages have a footer of their own. `dark`: across the whole page. */
export const SiteFooter = ({ dark = false }: { dark?: boolean }) => (
  <footer className={dark ? "bg-dark px-4 py-6 text-center text-sm text-white" : "mt-auto pt-8 pb-4 text-sm text-body"}>
    <PrivacyLink /> ·{" "}
    <Link href={`${PRIVACY}#credits`} prefetch={false} className={LINK}>
      Credits
    </Link>
  </footer>
);
