import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pt-2 pb-8">
        <SiteHeader />
        <h1 className="mt-4 text-2xl font-semibold">Page not found</h1>
        <p className="mt-1 text-body">The link may be wrong, or the trip is no longer shared.</p>
        <Link href="/" prefetch={false} className="mt-2 flex h-11 w-fit items-center font-medium text-brand">
          Plan a trip
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
