import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Island Hopper (working title)",
  description: "Island-hopping trip planner for Southeast Asia",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="bg-white text-slate-900 antialiased">{children}</body>
    </html>
  );
}
