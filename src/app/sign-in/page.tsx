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

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  if (!platform.accounts) notFound();
  const { next, error } = await searchParams;
  return (
    <>
      <main className="flex-1 md:grid md:grid-cols-2">
        <div className="bg-linear-to-b from-pink to-white px-4 pt-2 md:flex md:flex-col md:to-pink/30 md:px-6 md:pt-8 lg:px-12">
          <div className="mx-auto w-full max-w-md">
            <SiteHeader />
            <h1 className="mt-1 text-2xl font-semibold md:mt-14 md:text-4xl">Save your trips</h1>
            <p className="mt-1 text-sm text-heading md:mt-4 md:text-lg">
              Keep your trips, open them on any device, and share them with whoever you’re travelling with.
            </p>
          </div>
          {/* The favicon's suitcase, cut off by the panel's bottom edge: 400px wide, or as large as the text
              leaves room for. Lazy, so phones don't load it. */}
          <div className="relative mt-8 hidden min-h-40 flex-1 md:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/suitcase.svg" alt="" loading="lazy" width={512} height={614} className="absolute inset-x-0 bottom-0 mx-auto h-full max-h-[30rem] w-full object-contain object-bottom" />
          </div>
        </div>
        {/* From md up, the space above puts this heading level with the other one. */}
        <div className="px-4 pt-5 pb-8 md:px-6 md:pt-33 lg:px-12">
          <div className="mx-auto w-full max-w-md">
            <h2 className="mb-4 text-xl font-semibold md:mb-6 lg:text-2xl">Sign in or create an account</h2>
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
