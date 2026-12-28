// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlace } from "@/lib/place-index";
import { RoutePreview } from "./RoutePreview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mapSnapshot = vi.hoisted(() => vi.fn());
vi.mock("@/lib/map-snapshot", () => ({ mapSnapshot }));

describe("a trip's map preview", () => {
  let container: HTMLDivElement;
  let root: Root;
  let scrollIntoSight: () => Promise<void>;

  beforeEach(async () => {
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        scrollIntoSight = () => act(async () => {
          callback([{ isIntersecting: true }]);
          await vi.dynamicImportSettled();
        });
      }
      observe() {}
      disconnect() {}
    });
    mapSnapshot.mockReset();
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    await act(async () => root.render(<RoutePreview stops={["area-coron", "area-cebu-city"].map((id) => getPlace(id)!)} />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("has its numbers at once, and asks for the map only when on screen", async () => {
    mapSnapshot.mockResolvedValue("blob:map");
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toEqual(["1", "2"]);
    expect(mapSnapshot).not.toHaveBeenCalled();
    await scrollIntoSight();
    expect(mapSnapshot).toHaveBeenCalledTimes(1);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("blob:map");
    expect(container.textContent).toContain("OpenStreetMap");
  });

  it("stays a drawing when the map can't be had", async () => {
    mapSnapshot.mockResolvedValue(null);
    await scrollIntoSight();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelectorAll("circle")).toHaveLength(2);
  });
});
