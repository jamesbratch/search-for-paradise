import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { safeNext } from "@/lib/accounts/paths";
import { platform } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
  // Keeps the token from other sites. Not "no-referrer": the form's POST would then have no
  // Origin, which the route checks.
  referrer: "same-origin",
};

/**
 * Where a sign-in link leads. Opening it signs nobody in: mail scanners open links too,
 * and would use it up. The button does.
 */
export default async function ConfirmPage({ searchParams }: PageProps<"/sign-in/confirm">) {
  if (!platform.accounts) notFound();
  const { token, next } = await searchParams;
  if (typeof token !== "string") redirect("/sign-in");
  return (
    <div className="brand-top flex flex-1 flex-col">
      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-2 pb-8">
        <SiteHeader />
        <h1 className="mt-4 text-2xl font-semibold">Sign in</h1>
        <form method="post" action="/api/account/confirm">
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="next" value={safeNext(next)} />
          <p className="mt-1 text-sm text-body">Press the button to finish signing in on this device.</p>
          <button type="submit" className="mt-4 h-12 w-full cursor-pointer rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark">
            Sign in
          </button>
        </form>
      </main>
      <SiteFooter />
    </div>
  );
}
