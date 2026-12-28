import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrivacyLink } from "@/components/PrivacyLink";
import { SignInForm } from "@/components/SignInForm";
import { SiteLogo } from "@/components/SiteLogo";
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
    <main className="mx-auto min-h-dvh max-w-md px-4 pt-2">
      <SiteLogo />
      <h1 className="mt-4 text-2xl font-semibold">Sign in</h1>
      <p className="mt-1 text-sm text-slate-600">To save trips and share them. We keep your email address and your trips, not your name or picture. <PrivacyLink /></p>
      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
          {error === "INVALID_TOKEN"
            ? "That link has expired or has already been used. Ask for a new one."
            : "Signing in didn’t work. Try again."}
        </p>
      )}
      <SignInForm next={safeNext(next)} hasGoogle={platform.accounts.hasGoogle} linkMinutes={LINK_MINUTES} />
    </main>
  );
}
