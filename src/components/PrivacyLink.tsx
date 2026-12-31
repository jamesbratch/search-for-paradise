import Link from "next/link";

export const PRIVACY = "/privacy";

/** Beside a form that asks for an email address. SiteFooter has the one on every page. */
export const PrivacyLink = () => (
  <Link href={PRIVACY} prefetch={false} className="brand-link">
    Privacy
  </Link>
);
