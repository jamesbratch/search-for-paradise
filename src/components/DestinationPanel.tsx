import type { Destination } from "@/lib/types";

/** Bottom sheet below 768px, side panel from 768px up. */
export function DestinationPanel({
  destination,
  onClose,
}: {
  destination: Destination;
  onClose: () => void;
}) {
  return (
    <aside
      aria-label={destination.name}
      className="max-h-[50dvh] shrink-0 overflow-y-auto border-t border-slate-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:max-h-none md:w-96 md:border-t-0 md:border-l md:p-6"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="pt-2 text-xl font-semibold">{destination.name}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-2xl leading-none text-slate-600 hover:bg-slate-100"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <p className="mt-2 text-slate-700">{destination.shortDescription}</p>
      <ul aria-label="Best for" className="mt-4 flex flex-wrap gap-2">
        {destination.bestFor.map((tag) => (
          <li
            key={tag}
            className="rounded-full bg-teal-50 px-3 py-1 text-sm text-teal-900"
          >
            {tag}
          </li>
        ))}
      </ul>
    </aside>
  );
}
