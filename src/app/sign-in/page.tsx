import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrivacyLink } from "@/components/PrivacyLink";
import { SignInForm } from "@/components/SignInForm";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { LINK_MINUTES } from "@/lib/accounts/limits";
import { safeNext } from "@/lib/accounts/paths";
import { platform } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
};

/** Each with a line drawing on a 24-unit grid. */
const BENEFITS = [
  { text: "Keep every trip you plan", icon: "M6 4h12v16l-6-4-6 4z" },
  { text: "Open them on any device", icon: "M3 5h13v4M3 5v10h9M8 19h4M15 9h6v11h-6z" },
  { text: "Share them with friends", icon: "M4 12v8h16v-8M12 15V3M8 7l4-4 4 4" },
];

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  if (!platform.accounts) notFound();
  const { next, error } = await searchParams;
  return (
    <>
      <main className="flex-1 md:grid md:grid-cols-2">
        <div className="bg-linear-to-b from-pink to-white px-4 pt-2 md:flex md:flex-col md:to-pink/30 md:px-12 md:pt-8">
          <div className="mx-auto w-full max-w-md">
            <SiteHeader />
            <h1 className="mt-3 text-3xl font-semibold md:mt-14 md:text-4xl">Save your trips</h1>
            <ul className="mt-4 space-y-2 md:mt-8 md:space-y-4 md:text-lg">
              {BENEFITS.map(({ text, icon }) => (
                <li key={text} className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-brand md:size-11">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="size-5"
                    >
                      <path d={icon} />
                    </svg>
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>
          {/* The favicon's suitcase, cut off at the bottom like the panel. Lazy, so phones don't load it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-512.png" alt="" loading="lazy" width={224} height={224} className="mx-auto mt-auto hidden pt-10 md:block" />
        </div>
        <div className="px-4 pt-6 pb-8 md:flex md:items-center md:px-12">
          <div className="mx-auto w-full max-w-md">
            {error && (
              <p role="alert" className="mb-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
                {error === "INVALID_TOKEN"
                  ? "That link has expired or has already been used. Ask for a new one."
                  : "Signing in didn’t work. Try again."}
              </p>
            )}
            <SignInForm next={safeNext(next)} hasGoogle={platform.accounts.hasGoogle} linkMinutes={LINK_MINUTES} />
            <p className="mt-4 text-sm text-body">
              No password needed. <PrivacyLink />
            </p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
