// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignInForm } from "./SignInForm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const type = (value: string) =>
  act(async () => {
    const input = container.querySelector("input")!;
    // Past React's own setter, so that it sees the change.
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
const press = (label: string) =>
  act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent!.startsWith(label))!.click());
const shown = (selector: string) => act(() => vi.waitFor(() => expect(container.querySelector(selector)).not.toBeNull()));

it("says where to look for the email once the link is sent", async () => {
  vi.stubGlobal("fetch", async () => Response.json({}));
  await act(async () => root.render(<SignInForm next="/trips" hasGoogle={false} linkMinutes={10} />));
  expect(container.textContent).not.toContain("junk");
  await type("ann@example.com");
  await press("Email me");
  await shown("[role=status]");
  expect(container.textContent).toContain("ann@example.com");
  expect(container.querySelector("[role=status]")!.textContent).toContain(
    "Check your inbox. If it’s not there within a minute, look in your junk or spam folder and mark it as ‘not spam’ so the link works.",
  );
});

it("takes the code from the email, says when it is wrong, and goes on when it is right", async () => {
  const asked: [string, unknown][] = [];
  let answer = Response.json({ sent: true });
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    asked.push([path, JSON.parse(init.body as string)]);
    return answer;
  });
  const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  await act(async () => root.render(<SignInForm next="/trips" hasGoogle={false} linkMinutes={10} />));
  await type("ann@example.com");
  await press("Email me");
  await shown("[autocomplete=one-time-code]");

  answer = Response.json({ error: "wrong-code" }, { status: 400 });
  await type("000000");
  await press("Sign in");
  await shown("[role=alert]");
  expect(container.querySelector("[role=alert]")!.textContent).toContain("That code didn’t work");
  expect(go).not.toHaveBeenCalled();

  answer = Response.json({ error: "too-many-codes" }, { status: 429 });
  await press("Sign in");
  await act(() => vi.waitFor(() => expect(container.querySelector("[role=alert]")!.textContent).toContain("Use the link in the email")));

  answer = Response.json({ next: "/trips" });
  await type("123 456");
  await press("Sign in");
  await act(() => vi.waitFor(() => expect(go).toHaveBeenCalledWith("/trips")));
  expect(asked.at(-1)).toEqual(["/api/account/code", { email: "ann@example.com", code: "123 456", next: "/trips" }]);
});
