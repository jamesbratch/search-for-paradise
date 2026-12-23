import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

/**
 * `next dev` only:
 * - Dev-only pages end in ".dev.tsx" (the map style preview at /dev/map-styles): they
 *   are pages under `next dev` only, so production builds never include them.
 * - A phone on the same network (`npm run dev -- -H 0.0.0.0`) may load the dev
 *   server's scripts. Without this, its client code is blocked and no map draws.
 *   Private addresses only.
 */
export default function config(phase: string): NextConfig {
  return phase === PHASE_DEVELOPMENT_SERVER
    ? {
        ...nextConfig,
        pageExtensions: ["dev.tsx", "tsx", "ts", "jsx", "js"],
        allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "*.local"],
      }
    : nextConfig;
}
