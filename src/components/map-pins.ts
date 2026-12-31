import type { Box, Point } from "@/lib/pin-layout";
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
  dot.className = `grid place-items-center rounded-full border-2 font-bold shadow-md ${className}`;
  Object.assign(dot.style, { background: p.placePin, color: p.pinText, borderColor: p.pinRing });
  dot.textContent = text;
  return dot;
}

/**
 * A numbered stop: a 36px pin in a 44px box, its name below, which RouteMap shows or hides.
 * `compact` (the small maps on route ideas) is a 28px pin with no name, and not for tapping.
 */
export function createStopPin(name: string, number: number, { compact = false, onTap = () => {} } = {}) {
  const pin = document.createElement(compact ? "div" : "button");
  pin.setAttribute("aria-label", `Stop ${number}: ${name}`);
  pin.className = "relative z-10 grid size-11 cursor-pointer place-items-center rounded-full";
  const dot = document.createElement("span");
  dot.className = `grid place-items-center rounded-full font-bold shadow-lg ${compact ? "size-7 text-sm" : "size-9 text-base"}`;
  Object.assign(dot.style, {
    background: p.pin,
    color: p.pinText,
    border: `2px solid ${p.pinRing}`,
  });
  dot.textContent = String(number);
  if (compact) {
    pin.setAttribute("role", "img");
    pin.className = "pointer-events-none relative grid size-7 place-items-center";
    pin.append(dot);
    return pin;
  }
  const label = createName(name, "-mt-0.5 rounded-md px-2 py-0.5 text-sm font-bold", "");
  label.dataset.name = "";
  Object.assign(label.style, { background: p.pinLabelBg, color: p.pinLabelText });
  pin.setAttribute("type", "button");
  pin.addEventListener("click", (event) => {
    // Not a tap on the map as well.
    event.stopPropagation();
    onTap();
  });
  pin.append(dot, label);
  return pin;
}

/** The stop tapped last stands out from the others. */
export function markTapped(pin: HTMLElement, tapped: boolean) {
  (pin.firstElementChild as HTMLElement).style.background = tapped ? p.pinSelected : p.pin;
}

/** About the room a pin's name takes, hidden or not. A stop's is 14px bold; a place on offer's 12px, or 14px on wider screens. */
export function nameSize(pin: HTMLElement) {
  const { textContent } = pin.lastElementChild!;
  const large = "name" in (pin.lastElementChild as HTMLElement).dataset || window.matchMedia("(min-width: 768px)").matches;
  return { width: textContent.length * (large ? 8 : 6.8) + 14, height: large ? 24 : 20 };
}

/** Puts a pin's name at `box` (both on the map), or back below the pin. */
export function moveName(pin: HTMLElement, spot: Point, box: Box | null) {
  const label = pin.lastElementChild as HTMLElement;
  // From the middle of the pin's 44px box. Centred in its room, which is only about its width.
  Object.assign(label.style, box
    ? { left: `${(box.left + box.right) / 2 - spot.x + 22}px`, top: `${box.top - spot.y + 22}px`, marginTop: "0" }
    : { left: "", top: "", marginTop: "" });
}

/** For a pin moved aside: a dot where the stop really is, and a line to its pin. */
export function createTether() {
  const tether = document.createElement("span");
  tether.className = "pointer-events-none block size-2.5 rounded-full";
  Object.assign(tether.style, { background: p.routeCasing, border: `2px solid ${p.iconBg}` });
  const line = document.createElement("span");
  line.className = "absolute top-1/2 left-1/2 h-0.5 origin-left";
  line.style.background = p.routeCasing;
  tether.append(line);
  /** Points at the pin, `x` and `y` px away; hidden while the pin is in its place. */
  function pointAt({ x, y }: { x: number; y: number }) {
    const length = Math.hypot(x, y);
    tether.style.display = length < 6 ? "none" : "";
    line.style.width = `${length}px`;
    line.style.transform = `translateY(-50%) rotate(${Math.atan2(y, x)}rad)`;
  }
  return { element: tether, pointAt };
}

/**
 * A place near the trip's stops that is not in the trip; tapping it adds it. RouteMap hides
 * those without room, and sets data-fits where there is room for the name too: elsewhere
 * it shows on hover or focus. `popular` ones, on the home page, are larger.
 */
export function createAddPin(name: string, onAdd: () => void, { popular = false } = {}) {
  const pin = document.createElement("button");
  pin.type = "button";
  pin.setAttribute("aria-label", `Add ${name} to your trip`);
  pin.className =
    "group/pin relative grid size-11 cursor-pointer place-items-center hover:z-20 focus-visible:z-20";
  const label = createName(
    name,
    `-mt-1.5 rounded bg-white/90 px-1.5 py-0.5 font-semibold text-heading ${popular ? "text-xs md:text-sm" : "text-xs"}`,
    "group-hover/pin:block group-focus-visible/pin:block group-data-[fits=true]/pin:block",
  );
  pin.append(createDot("+", `${popular ? "size-8 text-xl" : "size-6 text-base"} leading-none`), label);
  pin.addEventListener("click", onAdd);
  return pin;
}

/** A day trip from a stop: a small square, named on the stop's card, and here to a screen reader or on hover. */
export function createDayTripPin(name: string) {
  const pin = document.createElement("span");
  pin.setAttribute("role", "img");
  pin.setAttribute("aria-label", `Day trip: ${name}`);
  pin.title = `Day trip: ${name}`;
  pin.dataset.dayTrip = "";
  // Turned inside the pin: MapLibre places the pin itself with a transform.
  const diamond = document.createElement("span");
  diamond.className = "block size-3.5 rotate-45 rounded-sm bg-accent shadow";
  diamond.style.border = `2px solid ${p.routeCasing}`;
  pin.append(diamond);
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
