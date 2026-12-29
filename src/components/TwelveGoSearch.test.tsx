// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"disableIframePageLoading":true,"disableJavaScriptFileLoading":true}}
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatTravelDay } from "@/lib/format";
import { FORM_SANDBOX, frameHeight, travelDayNote, TwelveGoSearch } from "./TwelveGoSearch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const beacon = vi.fn();
beforeEach(() => {
  beacon.mockClear();
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
});

describe("TwelveGoSearch", () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
  });
  afterEach(() => {
    host.remove();
  });

  it("shows nothing of 12Go's until the tap, then one sandboxed, prefilled form", async () => {
    const root = createRoot(host);
    const card = <TwelveGoSearch from="Kuta (Lombok)" to="Gili Trawangan" date="2027-02-04" />;
    await act(async () => root.render(card));
    expect(host.querySelector("iframe")).toBeNull();
    const button = host.querySelector("button")!;
    expect(button.textContent).toBe("Search this leg on 12GoAffiliate");

    await act(async () => button.click());
    const frames = host.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    const frame = frames[0];
    expect(frame.getAttribute("src")).toBe("/embed/12go-form?from=Kuta+Lombok&to=Gili+Trawangan&sub_id=sfp-leg");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox");
    expect(FORM_SANDBOX).not.toContain("allow-same-origin");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("loading")).toBe("lazy");
    expect(host.textContent).toContain("Set the date to Thu 4 Feb, your travel day.");
    expect(host.querySelector("button")).toBeNull();

    // A re-render keeps the one frame.
    await act(async () => root.render(card));
    expect(host.querySelectorAll("iframe")).toHaveLength(1);
    await act(async () => root.unmount());
  });

  it("on flight legs, one quieter line opens the same sandboxed form", async () => {
    const root = createRoot(host);
    await act(async () => root.render(<TwelveGoSearch from="Manila" to="Cebu" date="2027-02-04" quiet="flight" />));
    expect(host.querySelector("iframe")).toBeNull();
    const button = host.querySelector("button")!;
    expect(button.textContent).toBe("Ferry or bus instead?\u00a0Search on 12GoAffiliate");
    expect(button.className).not.toContain("font-semibold");
    await act(async () => button.click());
    const frame = host.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("/embed/12go-form?from=Manila&to=Cebu&sub_id=sfp-leg");
    expect(frame.getAttribute("sandbox")).toBe(FORM_SANDBOX);
    expect(host.textContent).toContain("Set the date to Thu 4 Feb, your travel day.");
    await act(async () => root.unmount());
  });
});

it.each([undefined, "flight", "local"] as const)("counts the tap on our own button (%s), and nothing from 12Go's form", async (quiet) => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<TwelveGoSearch from="Manila" to="Cebu" date="2027-02-04" quiet={quiet} />));
  expect(beacon).not.toHaveBeenCalled();
  await act(async () => host.querySelector("button")!.click());
  expect(beacon.mock.calls).toEqual([["/api/count", "click-12go"]]);
  // The frame's page isn't loaded here, so it gets a window to speak from.
  const frame = {};
  Object.defineProperty(host.querySelector("iframe")!, "contentWindow", { value: frame });
  for (const data of [{ type: "12go-form-opened" }, { type: "12go-form-height", height: 400 }, null]) {
    await act(async () => window.dispatchEvent(Object.assign(new Event("message"), { data, source: frame })));
  }
  expect(beacon).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
  host.remove();
});

describe("travel day", () => {
  it("names the day the traveller leaves the earlier stop", () => {
    expect(formatTravelDay("2027-02-04")).toBe("Thu 4 Feb");
    expect(travelDayNote("2027-02-01")).toBe("Set the date to Mon 1 Feb, your travel day.");
  });
});

describe("frameHeight", () => {
  const frame = {} as Window;
  const message = (data: unknown, source: unknown = frame) => ({ data, source }) as MessageEvent;

  it("takes the height only from its own frame's message", () => {
    expect(frameHeight(message({ type: "12go-form-height", height: 412.3 }), frame)).toBe(413);
    expect(frameHeight(message({ type: "12go-form-height", height: 412 }, {}), frame)).toBeNull();
    expect(frameHeight(message({ type: "other", height: 412 }), frame)).toBeNull();
    expect(frameHeight(message({ type: "12go-form-height", height: "412" }), frame)).toBeNull();
    expect(frameHeight(message("12go-form-height"), frame)).toBeNull();
    expect(frameHeight(message({ type: "12go-form-height", height: 412 }), null)).toBeNull();
  });

  it("keeps the frame within sensible bounds", () => {
    expect(frameHeight(message({ type: "12go-form-height", height: 99999 }), frame)).toBe(1200);
    expect(frameHeight(message({ type: "12go-form-height", height: 0 }), frame)).toBe(120);
  });
});
