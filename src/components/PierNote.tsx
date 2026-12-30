import { THAILAND_ADVICE_URL } from "@/lib/piers";

/** That an island's boats leave from an area UK travel advice is against (lib/piers.ts), with GOV.UK's page. */
export function PierNote({ note, className = "" }: { note: string | null; className?: string }) {
  if (!note) return null;
  return (
    <p className={`rounded-lg bg-amber-50 px-3 py-1 text-amber-950 ${className}`}>
      <span aria-hidden="true">⚠ </span>
      {note}{" "}
      <a href={THAILAND_ADVICE_URL} target="_blank" rel="noopener noreferrer" className="inline-block py-2 font-semibold underline">
        GOV.UK advice for Thailand
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </p>
  );
}
