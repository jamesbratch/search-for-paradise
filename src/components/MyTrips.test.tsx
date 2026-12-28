// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { groupTrips, MyTrips, type TripCard } from "./MyTrips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refresh = vi.fn();
const router = { push: vi.fn(), refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const TRIP: TripCard = {
  id: "7",
  title: "Honeymoon",
  shareToken: null,
  route: { href: "/trip?x&saved=7", startDate: "2027-03-01", endDate: "2027-03-11", nights: 10, stopCount: 2, countries: [{ code: "TH", name: "Thailand" }], preview: <svg data-preview="" /> },
};

describe("My trips", () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetched = vi.fn();
  const show = (trips: TripCard[]) => act(async () => root.render(<MyTrips email="me@example.com" trips={trips} serverToday="2026-12-28" />));
  const more = () => container.querySelector<HTMLButtonElement>("[aria-haspopup=menu]")!;
  const items = () => [...container.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
  const key = (name: string) => act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
  const choose = async (label: string) => {
    await act(async () => more().click());
    await act(async () => items().find((i) => i.textContent === label)!.click());
  };
  const sent = () => fetched.mock.calls.map(([url, init]) => `${init.method} ${url}`);

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 12), toFake: ["Date"] });
    fetched.mockReset().mockImplementation(async () => Response.json({}));
    vi.stubGlobal("fetch", fetched);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows a trip's facts, and a way to plan another", async () => {
    await show([TRIP]);
    const text = container.textContent;
    for (const part of ["Honeymoon", "1 Mar – 11 Mar 2027", "10 nights · 2 stops", "🇹🇭", "In 63 days", "Plan a new trip", "me@example.com"]) expect(text).toContain(part);
    expect(text).not.toContain("Shared");
    expect([...container.querySelectorAll("a[href='/trip?x&saved=7']")].map((a) => a.textContent)).toEqual(["", "Open trip: Honeymoon"]);
    // The picture opens the trip too.
    expect(container.querySelector("a[href='/trip?x&saved=7'] [data-preview]")).not.toBeNull();
  });

  it("has a menu for the keyboard: arrows go round, Escape closes and gives the focus back", async () => {
    await show([TRIP]);
    more().focus();
    await key("ArrowDown");
    expect(items().map((i) => i.textContent)).toEqual(["Rename", "Share", "Delete"]);
    expect(document.activeElement).toBe(items()[0]);
    await key("ArrowUp");
    expect(document.activeElement).toBe(items()[2]);
    await key("ArrowDown");
    expect(document.activeElement).toBe(items()[0]);
    await key("Escape");
    expect(items()).toEqual([]);
    expect(document.activeElement).toBe(more());
  });

  it("closes the menu on a press elsewhere", async () => {
    await show([TRIP]);
    await act(async () => more().click());
    await act(async () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(items()).toEqual([]);
  });

  it("shares, then shows the link and the badge", async () => {
    await show([TRIP]);
    await choose("Share");
    expect(sent()).toEqual(["POST /api/trips/7/share"]);
    await show([{ ...TRIP, shareToken: "abc" }]);
    expect(container.textContent).toContain("Shared");
    expect(container.querySelector("section input")).toHaveProperty("value", `${window.location.origin}/shared/abc`);
  });

  it("deletes only after a yes", async () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirm);
    window.confirm = confirm;
    await show([TRIP]);
    await choose("Delete");
    expect(sent()).toEqual([]);
    confirm.mockReturnValue(true);
    await choose("Delete");
    expect(sent()).toEqual(["DELETE /api/trips/7"]);
  });

  it("keeps a trip that can't be opened, to rename or delete", async () => {
    await show([{ ...TRIP, route: null }]);
    expect(container.textContent).toContain("can’t be opened any more");
    expect(container.textContent).not.toContain("Open trip");
    await act(async () => more().click());
    expect(items().map((i) => i.textContent)).toEqual(["Rename", "Delete"]);
  });

  it("puts trips ahead first, soonest on top, then past ones, latest on top", async () => {
    const on = (id: string, startDate: string, endDate: string): TripCard => ({ ...TRIP, id, title: id, route: { ...TRIP.route!, startDate, endDate } });
    const trips = [
      on("old", "2025-01-01", "2025-01-09"),
      { ...TRIP, id: "broken", title: "broken", route: null },
      on("later", "2027-06-01", "2027-06-09"),
      on("recent", "2026-12-01", "2026-12-27"),
      on("now", "2026-12-20", "2026-12-28"),
      on("soon", "2027-01-02", "2027-01-09"),
    ];
    const { ahead, past } = groupTrips(trips, "2026-12-28");
    expect(ahead.map((t) => t.id)).toEqual(["now", "soon", "later", "broken"]);
    expect(past.map((t) => t.id)).toEqual(["recent", "old"]);
    await show(trips);
    expect([...container.querySelectorAll("h2, h3")].map((h) => h.textContent)).toEqual(["Upcoming trips", "now", "soon", "later", "broken", "Past trips", "recent", "old"]);
    await show([TRIP]);
    expect(container.textContent).not.toContain("Past trips");
  });

  it("starts someone with no trips off", async () => {
    await show([]);
    expect(container.querySelector("h2")!.textContent).toBe("No trips yet");
    expect(container.querySelector("section a")!.getAttribute("href")).toBe("/");
  });
});
