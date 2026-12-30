// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FORM_WAIT_MS, TWELVE_GO_FORM } from "@/lib/twelve-go-form";
import { CountClicks } from "./CountClicks";
import { TwelveGoSearch } from "./TwelveGoSearch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let inserted: string[];
const beacon = vi.fn<(path: string, body: string) => boolean>();
const button = (leg: string) => host.querySelector<HTMLElement>(`[data-leg="${leg}"] button`);
const slot = (leg: string) => host.querySelector<HTMLElement>(`[data-leg="${leg}"] [data-uncounted]`);
const tap = (element: Element | null) =>
  act(async () => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    if (element!.tagName === "A") event.preventDefault();
    element!.dispatchEvent(event);
  });

function Page({ shown = true }: { shown?: boolean }) {
  return (
    <>
      {shown && ["a>b", "b>c"].map((leg) => (
        <div key={leg} data-leg={leg}>
          <TwelveGoSearch legKey={leg} travelling="Travelling Sun 24 Jan 2027 from Moalboal to El Nido." label={`Search ${leg}`} className="">Search this leg on 12Go</TwelveGoSearch>
        </div>
      ))}
      <CountClicks />
    </>
  );
}

beforeEach(async () => {
  vi.useFakeTimers();
  beacon.mockReset().mockReturnValue(true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  inserted = [];
  // The test browser must never fetch 12Go's script: the same HTML, with nothing to run.
  vi.spyOn(Range.prototype, "createContextualFragment").mockImplementation((html) => {
    inserted.push(String(html));
    const fragment = document.createDocumentFragment();
    fragment.append(Object.assign(document.createElement("script"), { type: "text/plain" }));
    const powered = document.createElement("div");
    powered.innerHTML = '<a href="https://12go.asia/?z=17995494&sub_id=sfp-form">12Go system</a>';
    fragment.append(powered);
    return fragment;
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<Page />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("adds 12Go's code, unchanged, only on a tap, and counts that tap", async () => {
  expect(inserted).toEqual([]);
  await tap(button("a>b"));
  expect(inserted).toEqual([TWELVE_GO_FORM]);
  expect(beacon.mock.calls).toEqual([["/api/count", "click-12go"]]);
  expect(host.textContent).toContain("Loading 12Go’s search form");
  expect(host.querySelector('[data-leg="a>b"] p')!.textContent).toBe("Travelling Sun 24 Jan 2027 from Moalboal to El Nido. Enter these places and set this date in the form below.");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Search a>b");
});

it("counts nothing inside the form", async () => {
  await tap(button("a>b"));
  beacon.mockClear();
  await tap(slot("a>b")!.querySelector("a"));
  expect(beacon).not.toHaveBeenCalled();
});

it("has one form open at a time: their script reads the date from the first on the page", async () => {
  await tap(button("a>b"));
  await tap(button("b>c"));
  expect(slot("a>b")).toBeNull();
  expect(button("a>b")).not.toBeNull();
  expect(slot("b>c")).not.toBeNull();
});

it("needs a new tap after leaving the page", async () => {
  await tap(button("a>b"));
  await act(async () => root.render(<Page shown={false} />));
  await act(async () => root.render(<Page />));
  expect(button("a>b")).not.toBeNull();
  expect(inserted).toHaveLength(1);
});

it("gives the plain link when the script fails, or no form has come after a while", async () => {
  for (const fail of [
    async () => void slot("a>b")!.querySelector("script")!.dispatchEvent(new Event("error")),
    async () => vi.advanceTimersByTime(FORM_WAIT_MS),
  ]) {
    await tap(button("a>b"));
    await act(fail);
    expect(host.querySelector('[data-leg="a>b"] p')!.textContent).toBe("Travelling Sun 24 Jan 2027 from Moalboal to El Nido.");
    const links = [...host.querySelectorAll<HTMLAnchorElement>('[data-leg="a>b"] a')];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://12go.asia/?z=17995494&sub_id=sfp-deeplink"]);
    beacon.mockClear();
    await tap(links[0]);
    expect(beacon.mock.calls).toEqual([["/api/count", "click-12go"]]);
    await tap(button("b>c"));
  }
});

it("keeps the form once it is there", async () => {
  await tap(button("a>b"));
  await act(async () => {
    slot("a>b")!.append(Object.assign(document.createElement("div"), { className: "one2go" }));
    await Promise.resolve();
  });
  await act(async () => void vi.advanceTimersByTime(FORM_WAIT_MS * 2));
  expect(slot("a>b")!.querySelector(".one2go")).not.toBeNull();
  expect(host.textContent).not.toContain("Loading");
});
