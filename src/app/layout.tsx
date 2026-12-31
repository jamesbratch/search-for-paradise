import type { Metadata } from "next";
import { CountClicks } from "@/components/CountClicks";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Search for Paradise", template: "%s · Search for Paradise" },
  applicationName: "Search for Paradise",
  description: "Island-hopping trip planner for Southeast Asia",
  // Plain files in public/, made by scripts/build-brand.mjs. Not files in app/ or next/og:
  // no image code belongs in the Worker.
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icon.png", type: "image/png", sizes: "32x32" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col bg-white text-body antialiased">
        {children}
        <CountClicks />
      </body>
    </html>
  );
}
