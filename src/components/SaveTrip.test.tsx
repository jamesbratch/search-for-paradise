// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveTrip } from "./SaveTrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const TRIP = "start=2027-03-01&end=2027-03-11&stops=phuket:4,koh-lanta:6&adults=2&currency=USD";

describe("Save trip", () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetched = vi.fn();
  const show = (trip = TRIP) => act(async () => root.render(<SaveTrip trip={trip} />));
  const press = () => act(async () => container.querySelector("button")!.click());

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

  it("saves only when pressed, and offers to save again after an edit", async () => {
    await show();
    expect(fetched).not.toHaveBeenCalled();
    await press();
    expect(JSON.parse(fetched.mock.calls[0][1].body)).toEqual({ trip: TRIP });
    expect(container.textContent).toContain("Saved.");
    await show(TRIP.replace("phuket:4", "phuket:5"));
    expect(container.querySelector("button")?.textContent).toBe("Save trip");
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
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(`?${TRIP}`);
    expect(container.textContent).toContain("Saved.");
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
