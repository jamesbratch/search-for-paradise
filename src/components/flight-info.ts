// Recent flight prices for flight legs, from /api/flights. Only cards of legs shown
// as flights ask, once each is on screen.

import type { Far, FlightAirport } from "@/lib/flights/airports";
import { type FlightPreview, NO_FLIGHT_PREVIEW } from "@/lib/flights/preview";

const UNAVAILABLE: FlightPreview = { ...NO_FLIGHT_PREVIEW, status: "unavailable" };

/** One request per leg, date and party per page load. */
const requests = new Map<string, Promise<FlightPreview>>();

const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

const airport = (value: unknown): FlightAirport | null => {
  const { iata, name } = (value ?? {}) as Record<string, unknown>;
  return typeof iata === "string" && /^[A-Z]{3}$/.test(iata) && typeof name === "string" ? { iata, name } : null;
};

const far = (value: unknown): Far | undefined => (value === "road" || value === "sea" ? value : undefined);

function readAirports(value: unknown): FlightPreview["airports"] {
  const a = (value ?? {}) as Record<string, unknown>;
  const [from, to] = [airport(a.from), airport(a.to)];
  if (!from || !to) return null;
  const [fromFar, toFar] = [far(a.fromFar), far(a.toFar)];
  return {
    from,
    to,
    fromReplaced: a.fromReplaced === true,
    toReplaced: a.toReplaced === true,
    several: a.several === true,
    ...(fromFar && { fromFar }),
    ...(toFar && { toFar }),
  };
}

/** Keeps only what the card uses, in the shape it expects. */
function read(body: unknown): FlightPreview {
  if (!body || typeof body !== "object") return UNAVAILABLE;
  const b = body as Record<string, unknown>;
  const status = b.status === "ok" || b.status === "none" ? b.status : "unavailable";
  const direct = b.direct as Record<string, unknown> | null | undefined;
  const withStops = b.withStops as Record<string, unknown> | null | undefined;
  const directPrice = number(direct?.priceUsd);
  const stopsPrice = number(withStops?.priceUsd);
  const transfers = withStops?.transfers;
  const total = withStops?.totalMinutes as Record<string, unknown> | null | undefined;
  const [shortest, longest, cheapest] = [number(total?.shortest), number(total?.longest), number(total?.cheapest)];
  const otherTransfers = number(withStops?.otherTransfers);
  const via =
    Array.isArray(withStops?.via) && withStops.via.length > 0 && withStops.via.every((v) => typeof v === "string")
      ? (withStops.via as string[])
      : null;
  const liveUrl = typeof b.liveUrl === "string" && b.liveUrl.startsWith("https://") ? b.liveUrl : null;
  return {
    status,
    month: typeof b.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(b.month) ? b.month : null,
    airports: readAirports(b.airports),
    direct: directPrice ? { priceUsd: directPrice, durationMinutes: number(direct?.durationMinutes) } : null,
    withStops:
      stopsPrice && typeof transfers === "number" && Number.isInteger(transfers) && transfers > 0
        ? {
            priceUsd: stopsPrice,
            tickets: number(withStops?.tickets) ?? 0,
            transfers,
            ...(otherTransfers && { otherTransfers }),
            via,
            totalMinutes: shortest && longest ? { shortest, longest, ...(cheapest && { cheapest }) } : null,
          }
        : null,
    liveUrl,
  };
}

export function loadFlights(fromId: string, toId: string, date: string, adults: number): Promise<FlightPreview> {
  const query = new URLSearchParams({ from: fromId, to: toId, date, adults: String(adults) });
  const key = query.toString();
  let request = requests.get(key);
  if (!request) {
    request = fetch(`/api/flights?${query}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(read)
      .catch(() => UNAVAILABLE)
      .then((preview) => {
        // Unavailable is about now: a card shown later may ask again.
        if (preview.status === "unavailable") requests.delete(key);
        return preview;
      });
    requests.set(key, request);
  }
  return request;
}

/** Tests only. */
export function resetFlightInfo() {
  requests.clear();
}
