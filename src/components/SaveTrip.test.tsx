// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveTrip } from "./SaveTrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const TRIP = "start=2027-03-01&end=2027-03-11&stops=phuket:4,koh-lanta:6&adults=2&currency=USD";

const EDITED = TRIP.replace("phuket:4", "phuket:5");
const OPENED = { saved: { id: "7", trip: TRIP } };

describe("Save trip", () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetched = vi.fn();
  const show = (trip = TRIP, props: Partial<Parameters<typeof SaveTrip>[0]> = {}) =>
    act(async () => root.render(<SaveTrip trip={trip} {...props} />));
  const buttons = () => [...container.querySelectorAll("button")];
  const press = (label = buttons()[0].textContent) => act(async () => buttons().find((b) => b.textContent === label)!.click());
  const labels = () => buttons().map((b) => b.textContent);
  const sent = () => fetched.mock.calls.map(([url, init]) => [init.method, url, JSON.parse(init.body).trip]);

  beforeEach(() => {
    push.mockReset();
    fetched.mockReset().mockImplementation(async () => Response.json({ id: "1" }));
    vi.stubGlobal("fetch", fetched);
    window.history.replaceState(null, "", `/trip?${TRIP}`);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("saves a new trip only when pressed; later edits are changes to it", async () => {
    await show();
    expect(fetched).not.toHaveBeenCalled();
    await press();
    expect(JSON.parse(fetched.mock.calls[0][1].body)).toEqual({ trip: TRIP });
    expect(container.textContent).toContain("Saved.");
    expect(window.location.search).toBe(`?${TRIP}&saved=1`);
    await show(EDITED);
    expect(labels()).toEqual(["Save changes", "Save as new trip"]);
  });

  it("sends someone signed out to sign in, and back to the same trip", async () => {
    fetched.mockImplementation(async () => Response.json({ error: "signed-out" }, { status: 401 }));
    await show();
    await press();
    const next = new URL(push.mock.calls[0][0], "http://x").searchParams.get("next");
    expect(next).toBe(`/trip?${TRIP}&save=1`);
  });

  it("saves once on the way back, and takes save=1 off the address", async () => {
    window.history.replaceState(null, "", `/trip?${TRIP}&save=1`);
    await show();
    await show();
    expect(sent()).toEqual([["POST", "/api/trips", TRIP]]);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(`?${TRIP}&saved=1`);
    expect(container.textContent).toContain("Saved.");
  });

  it("changes a trip opened from My trips, once it has been edited", async () => {
    await show(TRIP, OPENED);
    expect(labels()).toEqual(["Save changes", "Save as new trip"]);
    expect(buttons().every((b) => b.disabled)).toBe(true);
    await show(EDITED, OPENED);
    await press("Save changes");
    expect(sent()).toEqual([["PATCH", "/api/trips/7", EDITED]]);
    expect(container.textContent).toContain("Saved.");
  });

  it("or saves it as a new trip, which later edits then change", async () => {
    await show(EDITED, OPENED);
    await press("Save as new trip");
    expect(sent()).toEqual([["POST", "/api/trips", EDITED]]);
    expect(window.location.search).toBe(`?${EDITED}&saved=1`);
    const again = EDITED.replace("koh-lanta:6", "koh-lanta:5");
    await show(again, OPENED);
    await press("Save changes");
    expect(sent()[1]).toEqual(["PATCH", "/api/trips/1", again]);
  });

  it("is a copy when signed in and from a share link", async () => {
    window.history.replaceState(null, "", "/shared/token");
    await show(TRIP, { copy: true });
    expect(labels()).toEqual(["Save a copy"]);
    await press();
    expect(sent()).toEqual([["POST", "/api/trips", TRIP]]);
    // The share page keeps its address.
    expect(window.location.pathname + window.location.search).toBe("/shared/token");
  });

  it("never changes a saved trip on arrival, whatever the link says", async () => {
    window.history.replaceState(null, "", `/trip?${EDITED}&saved=7&save=1`);
    await show(EDITED, OPENED);
    expect(sent()).toEqual([["POST", "/api/trips", EDITED]]);
  });

  it("keeps the edit through a new sign-in, without saving it unasked", async () => {
    fetched.mockImplementation(async () => Response.json({ error: "signed-out" }, { status: 401 }));
    await show(EDITED, OPENED);
    await press("Save changes");
    expect(new URL(push.mock.calls[0][0], "http://x").searchParams.get("next")).toBe(`/trip?${EDITED}&saved=7`);
  });

  it("offers to save again when the trip was deleted meanwhile, and explains a duplicate", async () => {
    await show(EDITED, OPENED);
    fetched.mockImplementation(async () => Response.json({ error: "same" }, { status: 409 }));
    await press("Save changes");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("already exactly like this");
    fetched.mockImplementation(async () => Response.json({ error: "not-found" }, { status: 404 }));
    await press("Save changes");
    expect(labels()).toEqual(["Save trip"]);
  });

  it("says when the list is full or the save failed", async () => {
    fetched.mockImplementation(async () => Response.json({ error: "full" }, { status: 409 }));
    await show();
    await press();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("list is full");
    fetched.mockRejectedValue(new Error("offline"));
    await press();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Couldn’t save");
  });
});
