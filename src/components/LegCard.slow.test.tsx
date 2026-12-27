// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_TRANSPORT } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { resetLegInfo } from "./leg-info";
import { LegCard, SLOW_MS } from "./LegCard";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe("a leg card while 12Go is slow", () => {
  let container: HTMLDivElement;
  let root: Root;
  let answer: (body: unknown) => void;

  beforeEach(async () => {
    vi.useFakeTimers();
    resetLegInfo();
    // On screen at once.
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.callback([{ isIntersecting: true }]); }
      disconnect() {}
    });
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { answer = (body) => resolve(Response.json(body)); })));
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    const known = { ...NO_TRANSPORT, twelveGoSlug: "x" };
    await act(async () =>
      root.render(
        <LegCard from={getPlace("area-malapascua")!} to={getPlace("area-bantayan-island")!} fromTransport={known} toTransport={known} date="2027-02-06" today={null} adults={2} />,
      ),
    );
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const text = () => container.textContent;
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it("says it is still checking after a few seconds, until the answer", async () => {
    expect(text()).toContain("Checking 12Go…");
    await pass(SLOW_MS - 1);
    expect(text()).not.toContain("Still checking");
    await pass(1);
    expect(text()).toContain("Still checking 12Go…");
    expect(text()).not.toMatch(/unavailable|No typical/);

    await act(async () => { answer({ status: "none", timetable: null, slugs: {} }); await vi.advanceTimersByTimeAsync(0); });
    expect(text()).toContain("Usually by boat · check locally or search 12Go (rough guide)");
    expect(text()).toContain("Search this leg on 12Go");
    expect(text()).not.toMatch(/checking|unavailable|No typical/i);
  });

  it("asks 12Go about a short local leg too", async () => {
    const known = { ...NO_TRANSPORT, landmass: "bali" };
    await act(async () =>
      root.render(<LegCard from={getPlace("area-canggu")!} to={getPlace("area-uluwatu")!} fromTransport={known} toTransport={known} date="2027-02-06" today={null} adults={2} />),
    );
    expect(vi.mocked(fetch)).toHaveBeenLastCalledWith("/api/timetable?from=area-canggu&to=area-uluwatu");
  });

  it("says unavailable, not 'no typical times', when 12Go couldn't be had", async () => {
    await act(async () => { answer({ status: "unavailable", timetable: null, slugs: {} }); await vi.advanceTimersByTimeAsync(0); });
    expect(text()).toContain("Typical times unavailable right now");
    expect(text()).not.toMatch(/No typical times|checking/i);
  });
});
