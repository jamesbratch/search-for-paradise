// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { SignInForm } from "./SignInForm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());

it("says where to look for the email once the link is sent", async () => {
  vi.stubGlobal("fetch", async () => Response.json({}));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(<SignInForm next="/trips" hasGoogle={false} linkMinutes={10} />));
  expect(container.textContent).not.toContain("junk");
  const input = container.querySelector("input")!;
  await act(async () => {
    // Past React's own setter, so that it sees the change.
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, "ann@example.com");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await act(async () => container.querySelector("button")!.click());
  await act(() => vi.waitFor(() => expect(container.querySelector("[role=status]")).not.toBeNull()));
  expect(container.textContent).toContain("ann@example.com");
  expect(container.querySelector("[role=status]")!.textContent).toContain(
    "Check your inbox. If it’s not there within a minute, look in your junk or spam folder and mark it as ‘not spam’ so the link works.",
  );
  act(() => root.unmount());
  container.remove();
});
