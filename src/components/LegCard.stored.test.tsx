// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { getPlace } from "@/lib/place-index";
import { createMemoryStore } from "@/lib/store";
import { createTimetableService } from "@/lib/timetable/service";
import type { Timetable, TransportType } from "@/lib/timetable/types";
import { transportFor } from "@/lib/transport";
import { resetLegInfo } from "./leg-info";
import { LegCard } from "./LegCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const [UBUD, SANUR] = [getPlace("area-ubud")!, getPlace("area-sanur")!];
const row = (type: TransportType, price: [number, number], minutes: [number, number]) => ({
  type,
  priceUsd: { min: price[0], max: price[1] },
  durationMinutes: { min: minutes[0], max: minutes[1] },
  classes: [{ name: type, departures: ["08:00"] }],
});
/** As it was stored on 28 Dec 2026, before the check. */
const STORED: Timetable = { routes: [{ name: "Ubud - Sanur", link: null, rows: [row("van", [8, 11], [15, 25]), row("taxi", [20, 30], [45, 75])] }] };

afterEach(() => {
  resetLegInfo();
  vi.unstubAllGlobals();
});

it("hides a time no road allows in a timetable stored before the check, and keeps its price", async () => {
  const store = createMemoryStore();
  store.set("leg:area-ubud>area-sanur", { status: "ok", timetable: STORED, names: ["Ubud", "Sanur"], slugs: ["ubud", "sanur"] }, Date.now() + 60_000);
  store.set("leg-at:area-ubud>area-sanur", Date.now(), Date.now() + 60_000);
  const twelveGo = vi.fn<typeof fetch>();
  const { getTimetable } = createTimetableService({ store, fetchFn: twelveGo, log: () => {} });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.callback([{ isIntersecting: true }]); }
    disconnect() {}
  });
  vi.stubGlobal("fetch", vi.fn(async () => {
    const outcome = await getTimetable(UBUD, SANUR);
    return Response.json({ status: "ok", timetable: outcome.status === "ok" ? outcome.timetable : null, slugs: {} });
  }));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(<LegCard from={UBUD} to={SANUR} fromTransport={transportFor(UBUD.id)} toTransport={transportFor(SANUR.id)} date="2027-02-06" today={null} adults={2} />));
  await vi.waitFor(() => expect(container.textContent).toContain("Van · US$8–11"));
  // In the open timetable too.
  await act(async () => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  expect(container.textContent!.match(/Van · US\$8–11/g)).toHaveLength(2);
  expect(container.textContent!.match(/Taxi · US\$20–30 · 45 min–1 h 15/g)).toHaveLength(2);
  expect(container.textContent).not.toMatch(/15 min–|25 min/);
  expect(twelveGo).not.toHaveBeenCalled();
  await act(async () => root.unmount());
  container.remove();
});
