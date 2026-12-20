export const FIELD_CLASS =
  "mt-0.5 block h-11 w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 text-base font-normal";

export function DateField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="min-w-0 text-sm font-medium">
      {label}
      <input
        type="date"
        required
        value={value}
        min={min}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD_CLASS}
      />
    </label>
  );
}

export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="min-w-0 text-sm font-medium">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD_CLASS}
      >
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

/** Adults and currency, shared by the trip form and the suggestion form. */
export const ADULT_OPTIONS = Array.from({ length: 8 }, (_, i) => String(i + 1));
