// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareLink } from "./ShareLink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refuse = (name: string) => vi.fn().mockRejectedValue(new DOMException("no", name));

describe("Share link", () => {
  let container: HTMLDivElement;
  let root: Root;
  const execCommand = vi.fn();
  const show = (browser: { clipboard?: unknown; share?: unknown }, coarse = false) => {
    vi.stubGlobal("navigator", browser);
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: coarse } as MediaQueryList);
    return act(async () => root.render(<ShareLink path="/shared/abc" title="Honeymoon" />));
  };
  const labels = () => [...container.querySelectorAll("button")].map((b) => b.textContent);
  const press = (label: string) =>
    act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!.click());
  const said = () => container.querySelector("[role=status]")!.textContent;
  const field = () => container.querySelector("input")!;
  const url = `${window.location.origin}/shared/abc`;

  beforeEach(() => {
    document.execCommand = execCommand.mockReset().mockReturnValue(false);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("always shows the whole link, and says Copied! once it is", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    await show({ clipboard: { writeText } });
    expect(field().value).toBe(url);
    expect(field().readOnly).toBe(true);
    expect(said()).toBe("");
    await press("Copy link");
    expect(writeText).toHaveBeenCalledWith(url);
    expect(said()).toBe("Copied!");
  });

  it.each([["refused", { writeText: refuse("NotAllowedError") }], ["missing", undefined]])(
    "clipboard %s: tries the old way, and never says Copied! if that fails too",
    async (_, clipboard) => {
      await show({ clipboard });
      await press("Copy link");
      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(said()).toContain("copy it yourself");
      expect([field().selectionStart, field().selectionEnd]).toEqual([0, url.length]);
      execCommand.mockReturnValue(true);
      await press("Copy link");
      expect(said()).toBe("Copied!");
    },
  );

  it("offers the share sheet on phones only, and closing it is no error", async () => {
    const share = refuse("AbortError");
    await show({ share });
    expect(labels()).toEqual(["Copy link"]);
    act(() => root.unmount());
    root = createRoot(container);
    await show({ share }, true);
    expect(labels()).toEqual(["Share link", "Copy link"]);
    await press("Share link");
    expect(share).toHaveBeenCalledWith({ title: "Honeymoon", url });
    expect(said()).toBe("");
    share.mockRejectedValue(new DOMException("no", "NotAllowedError"));
    await press("Share link");
    expect(said()).toContain("Copy the link instead");
  });
});
