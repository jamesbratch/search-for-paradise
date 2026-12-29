// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CountClicks } from "./CountClicks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LINKS = (
  <div>
    <a id="agoda" href="https://www.agoda.com/partners/partnersearch.aspx?cid=9&amp;hid=2" rel="sponsored"><b>Hotel</b></a>
    <a id="flights" href="https://tp.media/r?x=1" data-link-source="aviasales">Flights</a>
    <a id="ours" href="/trip/hotels?stops=phuket:3">Hotels</a>
    <button id="button">Save</button>
  </div>
);
let host: HTMLDivElement;
let root: Root;
const beacon = vi.fn<(path: string, body: string) => boolean>();
/** Stopped from opening the link: the test browser would really go there. */
function click(selector: string, type = "click", button = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button });
  event.preventDefault();
  host.querySelector(selector)!.dispatchEvent(event);
}

beforeEach(async () => {
  beacon.mockReset().mockReturnValue(true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<>{LINKS}<CountClicks /></>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("sends the partner's name only, and leaves the links as they are", () => {
  const before = host.innerHTML;
  click("#agoda b");
  click("#flights", "auxclick", 1);
  expect(beacon.mock.calls).toEqual([["/api/count", "click-agoda"], ["/api/count", "click-aviasales"]]);
  expect(host.innerHTML).toBe(before);
  expect(window.location.hostname).toBe("localhost");
});

it("counts nothing else: our own links, buttons, a right click", () => {
  click("#ours");
  click("#button");
  click("#agoda", "auxclick", 2);
  expect(beacon).not.toHaveBeenCalled();
});

it("never gets in the way when the browser refuses", () => {
  beacon.mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(() => click("#agoda")).not.toThrow();
});
