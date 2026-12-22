// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlace, isKnownPlace } from "@/lib/place-index";
import { parseTripParams } from "@/lib/trip-url";
import type { TripStop } from "@/lib/types";
import { ItineraryPanel } from "./ItineraryPanel";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const QUERY =
  "start=2027-02-01&end=2027-02-10&stops=area-ubud:3,agoda-16842:2,area-gili-trawangan:4&adults=2&currency=USD";

// happy-dom has no layout: give each card a 100px-tall slot so the keyboard
// sensor can find the card above. Anything else sits in the list's box.
const CARD = 100;
function fakeLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const li = this.closest("li");
    const ol = li?.parentElement ?? this.closest("ol");
    const index = li && ol ? [...ol.children].indexOf(li) : 0;
    const top = li ? index * CARD : 0;
    const height = li ? CARD : (ol?.children.length ?? 1) * CARD;
    return DOMRect.fromRect({ x: 0, y: top, width: 343, height });
  });
}

const press = async (code: string, key: string) => {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { code, key, bubbles: true, cancelable: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

describe("reordering stops with the keyboard", () => {
  let container: HTMLDivElement;
  let root: Root;
  let stops: TripStop[];

  function render() {
    const trip = { ...parseTripParams(new URLSearchParams(QUERY), isKnownPlace)!, stops };
    root.render(
      <ItineraryPanel
        trip={trip}
        places={stops.map((s) => getPlace(s.destinationId)!)}
        transport={{}}
        expanded
        onToggleExpanded={noop}
        onEditStops={(edit) => {
          stops = edit(stops);
          render();
        }}
        undoStops={null}
        onSuggestOrder={noop}
        onCoveredHeightChange={noop}
      />,
    );
  }

  beforeEach(async () => {
    // No requests leave the test: legs fall back to having no timetable.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    fakeLayout();
    stops = parseTripParams(new URLSearchParams(QUERY), isKnownPlace)!.stops;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => render());
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const liveRegion = () => document.querySelector('[role="status"][aria-live]')?.textContent;
  const handle = (name: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="Reorder ${name}"]`)!;
  const names = () => [...container.querySelectorAll("ol > li h2")].map((h) => h.textContent);

  it("picks up with Space, moves up with ↑, drops with Space; nights follow the stop", async () => {
    act(() => handle("Gili Trawangan").focus());

    await press("Space", " ");
    expect(liveRegion()).toBe("Picked up Gili Trawangan, position 3 of 3.");

    await press("ArrowUp", "ArrowUp");
    expect(liveRegion()).toBe("Gili Trawangan is over position 2 of 3.");

    await press("Space", " ");
    expect(liveRegion()).toBe("Moved Gili Trawangan to position 2 of 3.");
    expect(stops).toEqual([
      { destinationId: "area-ubud", order: 0, nights: 3 },
      { destinationId: "area-gili-trawangan", order: 1, nights: 4 },
      { destinationId: "agoda-16842", order: 2, nights: 2 },
    ]);
    expect(names()).toEqual(["Ubud", "Gili Trawangan", "Lombok"]);
  });

  it("leaves the order alone when Escape cancels", async () => {
    act(() => handle("Gili Trawangan").focus());
    await press("Space", " ");
    await press("ArrowUp", "ArrowUp");
    await press("Escape", "Escape");
    expect(liveRegion()).toBe("Cancelled. Gili Trawangan stays at position 3 of 3.");
    expect(stops.map((s) => s.destinationId)).toEqual([
      "area-ubud",
      "agoda-16842",
      "area-gili-trawangan",
    ]);
  });
});
