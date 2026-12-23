import { TROPICAL as p } from "@/lib/map-style";
import { LEG_MODE_ICON, type LegMode } from "@/lib/route-arcs";

/** `visibility` holds the classes that decide when the name shows. */
function createName(name: string, className: string, visibility: string) {
  const label = document.createElement("span");
  label.className = `absolute top-full left-1/2 hidden -translate-x-1/2 whitespace-nowrap shadow ${className} ${visibility}`;
  label.textContent = name;
  return label;
}

function createDot(text: string, className: string) {
  const dot = document.createElement("span");
  dot.className = `grid place-items-center rounded-full border-2 border-white font-semibold text-white shadow-md ${className}`;
  dot.textContent = text;
  return dot;
}

/**
 * A numbered stop. Ignores taps so it never blocks an "add" pin beside it.
 * `compact` (the small maps on route ideas) is a 28px pin with no name.
 */
export function createStopPin(name: string, number: number, { compact = false } = {}) {
  const pin = document.createElement("div");
  pin.setAttribute("role", "img");
  pin.setAttribute("aria-label", `Stop ${number}: ${name}`);
  // A 36px pin in a 44px box, its name below.
  pin.className = "pointer-events-none relative z-10 grid size-11 place-items-center";
  const dot = document.createElement("span");
  dot.className = `grid place-items-center rounded-full font-bold shadow-lg ${compact ? "size-7 text-sm" : "size-9 text-base"}`;
  Object.assign(dot.style, {
    background: p.pin,
    color: p.pinText,
    border: `${compact ? 2 : 3}px solid ${p.routeCasing}`,
  });
  dot.textContent = String(number);
  if (compact) {
    pin.className = "pointer-events-none relative grid size-7 place-items-center";
    pin.append(dot);
    return pin;
  }
  const label = createName(
    name,
    "-mt-0.5 rounded-md px-2 py-0.5 text-sm font-bold",
    "group-data-[names=true]/map:block",
  );
  Object.assign(label.style, { background: p.pinLabelBg, color: p.pinLabelText });
  pin.append(dot, label);
  return pin;
}

/**
 * A full-guide place that is not in the trip; tapping it adds it. These sit close
 * together, so zooming out first hides their names (until hover or focus), then
 * the pins. RouteMap sets data-zoom to "far", "middle" or "close".
 */
export function createAddPin(name: string, onAdd: () => void) {
  const pin = document.createElement("button");
  pin.type = "button";
  pin.setAttribute("aria-label", `Add ${name} to your trip`);
  pin.className =
    "group/pin relative grid size-11 cursor-pointer place-items-center group-data-[zoom=far]/map:hidden hover:z-20 focus-visible:z-20";
  const label = createName(
    name,
    "-mt-1.5 rounded bg-white/90 px-1.5 py-0.5 text-xs font-semibold text-slate-900",
    "group-hover/pin:block group-focus-visible/pin:block group-data-[names=true]/map:group-data-[zoom=close]/map:block",
  );
  pin.append(createDot("+", "size-6 bg-slate-500 text-base leading-none"), label);
  pin.addEventListener("click", onAdd);
  return pin;
}

/**
 * The icon at a leg's middle: ✈, ⛴ or 🚐 when known (see legMode), otherwise a
 * small plain dot that claims nothing.
 */
export function createModeIcon(mode: LegMode) {
  const { icon, label } = LEG_MODE_ICON[mode];
  const element = document.createElement("span");
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", label);
  element.dataset.mode = mode;
  if (mode === "unknown") {
    element.className = "pointer-events-none block size-3 rounded-full shadow";
    Object.assign(element.style, { background: p.iconBorder, border: `2px solid ${p.iconBg}` });
    return element;
  }
  element.className =
    "pointer-events-none grid size-8 place-items-center rounded-full text-lg leading-none font-bold shadow";
  Object.assign(element.style, { background: p.iconBg, border: `2px solid ${p.iconBorder}`, color: p.iconBorder });
  element.textContent = icon;
  return element;
}
