import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto min-h-dvh max-w-xl px-4 pt-2">
      <SiteHeader />
      <h1 className="mt-4 text-2xl font-semibold">Page not found</h1>
      <p className="mt-1 text-slate-700">The link may be wrong, or the trip is no longer shared.</p>
      <Link href="/" prefetch={false} className="mt-2 flex h-11 w-fit items-center font-medium text-teal-800">
        Plan a trip
      </Link>
    </main>
  );
}
