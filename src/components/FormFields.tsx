export const FIELD_CLASS =
  "mt-0.5 block h-12 w-full min-w-0 rounded-lg border border-muted bg-white px-3 text-base font-normal";

/** Round a form's main button: pinned to the bottom of the screen on phones, straight under the form on wider ones. */
export const FORM_BAR_CLASS =
  "sticky bottom-0 -mx-4 mt-auto border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mx-0 md:mt-0 md:border-0 md:px-0 md:pb-10";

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
    <label className="min-w-0 text-sm font-semibold">
      {label}
      <span className="relative block">
        <input
          type="date"
          required
          value={value}
          min={min}
          onChange={(event) => onChange(event.target.value)}
          className={FIELD_CLASS}
        />
        {/* Only on iPhones and iPads, which show an empty date as a blank box. Others show their own "dd/mm/yyyy". */}
        {value === "" && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 hidden items-center truncate px-[13px] text-base font-normal text-muted supports-[-webkit-touch-callout:none]:flex"
          >
            Choose a date
          </span>
        )}
      </span>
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
    <label className="min-w-0 text-sm font-semibold">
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
