/** `visibility` holds the classes that decide when the name shows. */
function createName(name: string, visibility: string) {
  const label = document.createElement("span");
  label.className = `absolute top-9 left-1/2 hidden -translate-x-1/2 rounded bg-white/90 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-slate-900 shadow-sm ${visibility}`;
  label.textContent = name;
  return label;
}

function createDot(text: string, className: string) {
  const dot = document.createElement("span");
  dot.className = `grid place-items-center rounded-full border-2 border-white font-semibold text-white shadow-md ${className}`;
  dot.textContent = text;
  return dot;
}

/** A numbered stop. Ignores taps so it never blocks an "add" pin beside it. */
export function createStopPin(name: string, number: number) {
  const pin = document.createElement("div");
  pin.setAttribute("role", "img");
  pin.setAttribute("aria-label", `Stop ${number}: ${name}`);
  pin.className = "pointer-events-none z-10 grid size-11 place-items-center";
  pin.append(
    createDot(String(number), "size-7 bg-teal-700 text-sm"),
    createName(name, "group-data-[names=true]/map:block"),
  );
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
    "group/pin grid size-11 cursor-pointer place-items-center group-data-[zoom=far]/map:hidden hover:z-20 focus-visible:z-20";
  pin.append(
    createDot("+", "size-6 bg-slate-500 text-base leading-none"),
    createName(
      name,
      "group-hover/pin:block group-focus-visible/pin:block group-data-[names=true]/map:group-data-[zoom=close]/map:block",
    ),
  );
  pin.addEventListener("click", onAdd);
  return pin;
}
