import type { NextRequest } from "next/server";
import { createPriceFinder } from "@/lib/agoda-prices";
import { priceRequestSchema } from "@/lib/price-request";
import { createRateLimiter } from "@/lib/rate-limit";

const REQUESTS_PER_MINUTE = 30;

const findPrices = createPriceFinder();
const isAllowed = createRateLimiter(REQUESTS_PER_MINUTE, 60_000);

/** The caller's address. Only trustworthy behind a proxy that sets this header. */
const clientIp = (request: NextRequest) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

/** POST /api/prices returns a live Agoda price, or "unavailable", per hotel. */
export async function POST(request: NextRequest) {
  if (!isAllowed(clientIp(request))) {
    return Response.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = priceRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  return Response.json({ prices: await findPrices(parsed.data) });
}
