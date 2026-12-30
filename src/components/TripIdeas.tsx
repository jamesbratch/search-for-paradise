"use client";

import { useEffect, useRef, useState } from "react";
import { isPickerOnly } from "@/lib/regions";
import { COUNTRY_CHOICES, countryName } from "@/lib/suggest/countries";
import { type Idea, type IdeasRequest, MAX_ANCHORS, MONTHS, type Understood } from "@/lib/suggest/describe";
import { errorIn, RESTING, type SuggestError } from "@/lib/suggest/errors";
import { DAY_TRIPS } from "@/lib/suggest/day-trips";
import { MAX_TRIP_NIGHTS } from "@/lib/suggest/options";
import { TAG_IDS, TAGS, type Tag, tagsAmong, withoutTag } from "@/lib/suggest/tags";
import type { CountryCode, Place } from "@/lib/types";
import { AdviceWarning } from "./AdviceWarning";
import { FindingIdeas } from "./FindingIdeas";

/** "Try again" only where that can help. */
export const IDEA_ERRORS: Record<SuggestError, string> = {
  busy: "Ideas are busy right now. Try again shortly, or search for a place.",
  failed: "Ideas aren’t working right now. Try again, or search for a place.",
  resting: RESTING,
  unavailable: "Ideas aren’t available at the moment. Search for a place instead.",
  "no-options": "We couldn’t find ideas for this. Change what we understood, or search for a place.",
  "too-few-places": "We don’t know other places there yet. Choose another country, or search for a place.",
};

/** What to ask for, or null while there is nothing to search near. */
export function ideasRequest({ anchors, countryCode, days, month, interests }: Understood): IdeasRequest | null {
  if (!anchors.length && !countryCode) return null;
  return { anchorIds: anchors.map((p) => p.id), countryCode, days, month, interests };
}

/** POST /api/ideas; throws the kind of failure. */
async function ask<T>(body: object, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/ideas", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  }).catch(() => null);
  if (!response?.ok) throw response ? await errorIn(response) : "failed";
  return response.json().catch(() => {
    throw "failed";
  });
}

type Answer = { ideas: Idea[]; generatedBy: string | null; /** Worth asking again, without `quick`. */ more?: true };
type Shown = { request: string; ideas: Idea[]; generatedBy: string | null };

/**
 * "Describe your trip in words": what we understood, to correct, then places for it.
 * Mounted once per description.
 */
export function TripIdeas({
  text,
  chosenIds,
  onAdd,
  onClose,
}: {
  text: string;
  chosenIds: string[];
  onAdd: (place: Place) => void;
  onClose: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [understood, setUnderstood] = useState<Understood | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [loading, setLoading] = useState<"words" | "ideas" | null>("words");
  const [error, setError] = useState<SuggestError | null>(null);

  /** Runs one request at a time: a newer one, or closing, drops the last. */
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    controller.current?.abort();
    const { signal } = (controller.current = new AbortController());
    try {
      await work(signal);
    } catch (kind) {
      if (!signal.aborted) setError(typeof kind === "string" ? (kind as SuggestError) : "failed");
    }
    if (!signal.aborted) setLoading(null);
  }

  async function loadIdeas(request: IdeasRequest, signal: AbortSignal) {
    const { ideas, generatedBy, more } = await ask<Answer>({ ...request, quick: true }, signal);
    if (signal.aborted) return;
    const shownFor = JSON.stringify(request);
    setShown({ request: shownFor, ideas, generatedBy });
    setLoading(null);
    if (!more) return;
    // The AI's words go in place of "Known for", on the same places in the same order.
    // Without them nothing is missing, so a failure isn't mentioned.
    const full = await ask<Answer>(request, signal).catch(() => null);
    if (signal.aborted || !full) return;
    const better = new Map(full.ideas.map((idea) => [idea.place.id, idea]));
    setShown({ request: shownFor, ideas: ideas.map((idea) => better.get(idea.place.id) ?? idea), generatedBy: full.generatedBy });
  }

  const readWords = () =>
    run(async (signal) => {
      const answer = await ask<{ understood: Understood }>({ text }, signal);
      if (signal.aborted) return;
      setUnderstood(answer.understood);
      const request = ideasRequest(answer.understood);
      // A name with several meanings is settled first.
      if (!request || answer.understood.unclear.length) return;
      setLoading("ideas");
      await loadIdeas(request, signal);
    });

  const start = useRef(readWords);
  useEffect(() => {
    heading.current?.focus();
    void start.current();
    return () => controller.current?.abort();
  }, []);

  const request = understood && ideasRequest(understood);
  const outdated = request !== null && shown?.request !== JSON.stringify(request);

  function retry() {
    setError(null);
    setLoading(understood ? "ideas" : "words");
    if (!understood) void readWords();
    else if (request) void run((signal) => loadIdeas(request, signal));
  }

  return (
    <section aria-label="Trip ideas" className="mt-2 rounded-lg border border-violet-300 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 pt-2 font-semibold break-words outline-none">
          Ideas for “{text}”
        </h2>
        <button type="button" onClick={onClose} className="h-11 shrink-0 cursor-pointer px-1 text-sm text-slate-700 hover:underline">
          Close
        </button>
      </div>

      {understood && (
        <UnderstoodForm
          value={understood}
          onChange={(value) => {
            // An answer to the old choices is no longer wanted.
            controller.current?.abort();
            setLoading(null);
            setError(null);
            setUnderstood(value);
          }}
        />
      )}

      <p role="status" className="mt-2 text-sm text-slate-700 empty:hidden">
        {loading ? (
          <FindingIdeas first={loading === "words" ? "Reading your description…" : "Finding places…"} />
        ) : error ? (
          IDEA_ERRORS[error]
        ) : understood && !request ? (
          "Which country is it? Choose one above to get ideas."
        ) : null}
      </p>
      {!loading && (understood ? request && outdated : error) && error !== "unavailable" && error !== "resting" && (
        <button
          type="button"
          onClick={retry}
          className="mt-2 h-11 w-full cursor-pointer rounded-lg border border-teal-700 font-semibold text-teal-800 hover:bg-teal-50"
        >
          {error ? "Try again" : shown ? "Update ideas" : "Get ideas"}
        </button>
      )}

      {understood && <NamedPlaces places={understood.anchors} chosenIds={chosenIds} onAdd={onAdd} />}
      {shown && !loading && !outdated && (
        <IdeaList ideas={shown.ideas} generatedBy={shown.generatedBy} chosenIds={chosenIds} onAdd={onAdd} />
      )}
    </section>
  );
}

const CHIP = "inline-flex h-11 max-w-full items-center rounded-full border border-slate-400 bg-white text-sm";

/** Everything we understood, each part to change or take away. */
export function UnderstoodForm({ value, onChange }: { value: Understood; onChange: (value: Understood) => void }) {
  const { anchors, unclear, notCovered, countryCode, days, month, interests } = value;
  const set = (part: Partial<Understood>) => onChange({ ...value, ...part });
  const settle = (name: string, place?: Place) =>
    set({
      unclear: unclear.filter((u) => u.name !== name),
      anchors:
        place && !anchors.some((p) => p.id === place.id) && anchors.length < MAX_ANCHORS ? [...anchors, place] : anchors,
    });
  const chips = tagsAmong(interests);
  const unused = TAG_IDS.filter((tag) => !chips.includes(tag));

  return (
    <div role="group" aria-label="Here’s what I understood" className="mt-1">
      <h3 className="text-sm font-semibold">Here’s what I understood</h3>
      <div className="mt-1 flex flex-wrap gap-2">
        {anchors.map((place) => (
          <RemovableChip key={place.id} label={place.name} onRemove={() => set({ anchors: anchors.filter((p) => p !== place) })} />
        ))}
        <SelectChip
          label="Country"
          value={countryCode ?? ""}
          onChange={(code) => set({ countryCode: (code || null) as CountryCode | null })}
          options={[
            ["", anchors.length ? [...new Set(anchors.map((p) => countryName(p.countryCode)))].join(" & ") : "Choose a country"],
            ...COUNTRY_CHOICES.filter((c) => !anchors.length || anchors.some((p) => p.countryCode !== c.code)).map(
              ({ code, name }): [string, string] => [code, name],
            ),
          ]}
        />
        <SelectChip
          label="Trip length"
          value={String(days ?? "")}
          onChange={(n) => set({ days: n ? Number(n) : null })}
          options={[["", "Any length"], ...Array.from({ length: MAX_TRIP_NIGHTS }, (_, i): [string, string] => [String(i + 1), i ? `${i + 1} days` : "1 day"])]}
        />
        <SelectChip
          label="Month"
          value={String(month ?? "")}
          onChange={(n) => set({ month: n ? Number(n) : null })}
          options={[["", "Any month"], ...MONTHS.map((name, i): [string, string] => [String(i + 1), name])]}
        />
        {chips.map((tag) => (
          <RemovableChip key={tag} label={TAGS[tag]} onRemove={() => set({ interests: withoutTag(interests, tag) })} />
        ))}
        {unused.length > 0 && (
          <SelectChip
            label="Add an interest"
            value=""
            onChange={(tag) => tag && set({ interests: [...interests, [tag as Tag]] })}
            options={[["", "+ Interest"], ...unused.map((i): [string, string] => [i, TAGS[i]])]}
          />
        )}
      </div>

      {unclear.map(({ name, options }) => (
        <div key={name} role="group" aria-label={`Which ${name}?`} className="mt-2">
          <p className="text-sm font-medium">Which “{name}” do you mean?</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {options.map((place) => (
              <button
                key={place.id}
                type="button"
                onClick={() => settle(name, place)}
                className="min-h-11 cursor-pointer rounded-full border border-teal-700 px-4 text-sm font-medium text-teal-800 hover:bg-teal-50"
              >
                {place.name}, {place.country}
              </button>
            ))}
            <button type="button" onClick={() => settle(name)} className="h-11 cursor-pointer px-1 text-sm text-slate-700 hover:underline">
              None of these
            </button>
          </div>
        </div>
      ))}

      {notCovered.length > 0 && (
        <p className="mt-2 text-sm text-slate-700">
          <span className="font-medium">Not covered yet:</span> {notCovered.join(", ")}
        </p>
      )}
    </div>
  );
}

function RemovableChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className={`${CHIP} pl-3`}>
      <span className="truncate">{label}</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="flex size-11 shrink-0 cursor-pointer items-center justify-center text-slate-600 hover:text-slate-950">
        <span aria-hidden="true">✕</span>
      </button>
    </span>
  );
}

function SelectChip({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`${CHIP} cursor-pointer px-3 ${value ? "" : "text-slate-600"}`}
    >
      {options.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  );
}

function AddButton({ place, added, onAdd }: { place: Place; added: boolean; onAdd: (place: Place) => void }) {
  return (
    <button
      type="button"
      disabled={added}
      onClick={() => onAdd(place)}
      aria-label={added ? `${place.name} (added)` : `Add ${place.name}`}
      className="h-11 shrink-0 cursor-pointer rounded-full border border-teal-700 px-4 text-sm font-medium text-teal-800 hover:bg-teal-50 disabled:cursor-default disabled:bg-teal-50 disabled:text-slate-600"
    >
      {added ? "✓ Added" : "+ Add"}
    </button>
  );
}

/** The places the traveller named, to add too. A region's towns come among the ideas instead. */
function NamedPlaces({ places, chosenIds, onAdd }: { places: Place[]; chosenIds: string[]; onAdd: (place: Place) => void }) {
  const stops = places.filter((p) => !isPickerOnly(p.id));
  if (!stops.length) return null;
  return (
    <>
      <h3 className="mt-3 text-sm font-semibold">You mentioned</h3>
      <ul>
        {stops.map((place) => (
          <li key={place.id} className="py-1">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0">{place.name}</span>
              <AddButton place={place} added={chosenIds.includes(place.id)} onAdd={onAdd} />
            </div>
            <AdviceWarning place={place} />
          </li>
        ))}
      </ul>
    </>
  );
}

const km = new Intl.NumberFormat("en-GB");

export function IdeaList({
  ideas,
  generatedBy,
  chosenIds,
  onAdd,
}: {
  ideas: Idea[];
  /** Null when the AI wrote none of it. */
  generatedBy: string | null;
  chosenIds: string[];
  onAdd: (place: Place) => void;
}) {
  return (
    <>
      <h3 className="mt-3 text-sm font-semibold">Places to add</h3>
      <ul aria-label="Places to add" className="divide-y divide-slate-200">
        {ideas.map(({ place, reason, matches, close, from }) => (
          <li key={place.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-semibold">
                {place.name} <span className="text-sm font-normal text-slate-600">{place.country}</span>
                {close && <span className="ml-2 rounded border border-slate-400 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">Close match</span>}
              </p>
              {reason ? (
                <p className="text-sm">
                  <span className="mr-1 rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-950">AI suggestion</span>
                  {reason}
                </p>
              ) : (
                <p className="text-sm">Known for: {matches.map((tag) => TAGS[tag]).join(", ")}</p>
              )}
              {DAY_TRIPS[place.id] && <p className="text-sm">{DAY_TRIPS[place.id]}</p>}
              {from && (
                <p className="mt-0.5 text-sm text-slate-600">
                  {km.format(from.km)} km from {from.name} · {from.flight && <span aria-hidden="true">✈ </span>}
                  {from.how}
                </p>
              )}
            </div>
            <AddButton place={place} added={chosenIds.includes(place.id)} onAdd={onAdd} />
          </li>
        ))}
      </ul>
      <p className="mt-1 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-950">
        {generatedBy && (
          <>
            <strong>AI suggestions</strong> · generated by {generatedBy}.{" "}
          </>
        )}
        Places are chosen from our own list. Distances are straight lines and
        ways to get there are a rough guide, both from our own data.
        {ideas.some((i) => i.from?.flight) && " Direct flights are from recent searches on Aviasales, not live."}
      </p>
    </>
  );
}
