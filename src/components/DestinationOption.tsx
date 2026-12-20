import type { Destination } from "@/lib/types";

/** A checklist row. The whole row is the checkbox's label, so it all toggles. */
export function DestinationOption({
  destination,
  checked,
  onToggle,
}: {
  destination: Destination;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-lg border border-slate-300 p-3 has-checked:border-teal-700 has-checked:bg-teal-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="size-5 shrink-0 accent-teal-700 outline-none"
      />
      <span className="min-w-0">
        <span className="block font-semibold">{destination.name}</span>
        <span className="block text-sm text-slate-600">
          {destination.bestFor.join(" · ")}
        </span>
      </span>
    </label>
  );
}
