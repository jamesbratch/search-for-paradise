"use client";

import { type KeyboardEvent, type Ref, useEffect, useId, useRef, useState } from "react";

export type MenuAction = { label: string; onSelect: () => void; danger?: boolean };

/**
 * A "⋯" button with a menu, as ARIA describes one: arrows, Home and End move, Escape and
 * Tab close, and the focus goes back to the button. It opens upwards, over its card.
 */
export function ActionMenu({ label, actions, disabled, buttonRef }: { label: string; actions: MenuAction[]; disabled: boolean; buttonRef: Ref<HTMLButtonElement> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const items = () => [...box.current!.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
  const focusButton = () => box.current!.querySelector<HTMLButtonElement>("[aria-haspopup]")!.focus();

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" || event.key === "Tab") {
      // Tab then moves on from the button.
      focusButton();
      setOpen(false);
      return;
    }
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    all.at(to % all.length)?.focus();
  }

  return (
    <div ref={box} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        // Not "disabled", which would lose the focus.
        aria-disabled={disabled}
        onClick={() => setOpen(!open && !disabled)}
        onKeyDown={(event) => {
          if (open || disabled || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
          event.preventDefault();
          setOpen(true);
        }}
        className="grid size-11 cursor-pointer place-items-center rounded-lg border border-slate-400 text-xl leading-none font-bold text-slate-700 hover:bg-slate-100 aria-disabled:cursor-wait"
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className="absolute right-0 bottom-full z-10 mb-1 w-44 rounded-lg border border-slate-300 bg-white py-1 shadow-lg"
        >
          {actions.map(({ label: text, onSelect, danger }) => (
            <button
              key={text}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                focusButton();
                setOpen(false);
                onSelect();
              }}
              className={`flex h-11 w-full cursor-pointer items-center px-4 text-left font-medium hover:bg-slate-100 focus:bg-slate-100 focus:outline-2 focus:-outline-offset-2 focus:outline-teal-700 ${danger ? "text-red-800" : "text-slate-800"}`}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
