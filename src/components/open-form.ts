// The leg whose 12Go search form is open, "from>to". One at a time: 12Go's script takes the
// date from the first form on the page, so a second would search for the first one's day.

let openLeg: string | null = null;
const listeners = new Set<() => void>();

export const openFormLeg = () => openLeg;

export function openForm(leg: string) {
  set(leg);
}

/** Closes that leg's form, if it is the one open. */
export function closeForm(leg: string) {
  if (openLeg === leg) set(null);
}

export function subscribeOpenForm(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function set(leg: string | null) {
  openLeg = leg;
  for (const listener of listeners) listener();
}
