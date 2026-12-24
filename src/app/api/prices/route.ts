import type { NextRequest } from "next/server";
import { createPriceFinder } from "@/lib/agoda-prices";
import { platform } from "@/lib/platform";
import { priceRequestSchema } from "@/lib/price-request";
import { visitorOf } from "@/lib/visitor";

const findPrices = createPriceFinder();

/** POST /api/prices returns a live Agoda price, or "unavailable", per hotel. */
export async function POST(request: NextRequest) {
  if (!(await platform.allow("prices", visitorOf(request)))) {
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
