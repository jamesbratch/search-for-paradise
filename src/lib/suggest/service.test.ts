import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, type AiProvider } from "../ai";
import { placeEntries } from "../place-index";
import type { SuggestRequest } from "./options";
import { cacheKey, createSuggestionService, ROUTES_TIMEOUT_MS } from "./service";
import { createWorkersAiProvider } from "../ai/workers-ai";
import { createMemoryStore } from "../store";

const REQUEST: SuggestRequest = {
  countryCode: "TH",
  startDate: "2027-11-03",
  endDate: "2027-11-24",
  interests: ["beaches", "diving"],
  pace: "balanced",
};
const GOOD = {
  options: [
    {
      title: "Andaman islands",
      summary: "Beaches and reefs.",
      stops: [
        { placeId: "phuket", nights: 7 },
        { placeId: "koh-phi-phi", nights: 7 },
        { placeId: "koh-lanta", nights: 7 },
      ],
    },
  ],
};

let askForJson: ReturnType<typeof vi.fn<AiProvider["askForJson"]>>;
const service = (dailyCap = 200, provider: AiProvider | null = { label: "Test AI", askForJson }) =>
  createSuggestionService({ getProvider: () => provider, entries: placeEntries, dailyCap });

/** A route of our own, with why the AI gave none. */
const ours = (because: string) => ({ ok: true, generatedBy: null, because, options: [expect.objectContaining({ stops: expect.any(Array) })] });
const byAi = (result: { ok: boolean; generatedBy?: string | null }) => result.ok && result.generatedBy === "Test AI";

beforeEach(() => {
  askForJson = vi.fn<AiProvider["askForJson"]>().mockResolvedValue(GOOD);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("suggestion service", () => {
  it("rests without asking or using up the daily cap, but still gives kept answers", async () => {
    let resting = false;
    const suggest = service(2, { label: "Test AI", askForJson, isResting: () => resting });
    expect((await suggest(REQUEST, "a")).ok).toBe(true);
    resting = true;
    expect((await suggest(REQUEST, "b")).ok).toBe(true);
    for (const visitor of ["c", "d", "e"]) expect(await suggest({ ...REQUEST, pace: "packed" }, visitor)).toEqual(ours("resting"));
    expect(askForJson).toHaveBeenCalledTimes(1);
    resting = false;
    expect((await suggest({ ...REQUEST, pace: "packed" }, "f")).ok).toBe(true);
  });

  it("rests when the AI says the day's allocation is used up", async () => {
    askForJson.mockRejectedValue(new AiError("resting", "3036"));
    expect(await service()(REQUEST, "ip")).toEqual(ours("resting"));
  });

  it("returns checked routes with their places", async () => {
    const result = await service()(REQUEST, "ip");
    expect(result).toMatchObject({ ok: true, generatedBy: "Test AI" });
    if (!result.ok) return;
    expect(result.options[0].stops.map((s) => [s.place.name, s.nights])).toEqual([
      ["Phuket", 7], ["Koh Phi Phi", 7], ["Koh Lanta", 7],
    ]);
  });

  describe("places held back for travel advice", () => {
    const PH: SuggestRequest = { ...REQUEST, countryCode: "PH", pace: "relaxed" };
    const stop = (placeId: string, placeName: string, nights = 7) => ({ placeId, placeName, nights });
    const option = (title: string, stops: object[], text: object = {}) => ({ title, chips: [], summary: "Beaches.", stops, ...text });

    it("are not sent to the AI", async () => {
      await service()(PH, "ip");
      const { prompt } = askForJson.mock.calls[0][0];
      expect(prompt).toContain("Siargao");
      expect(prompt).not.toMatch(/Davao|Cagayan De Oro|General Santos|Zamboanga|Butuan/);
    });

    it("are dropped from its reply, by id or by name, and so are unknown ones; the nights still add up", async () => {
      askForJson.mockResolvedValue({
        options: [option("Surf south", [stop("agoda-18041", "Siargao Island"), stop("agoda-9360", "Davao City"), stop("made-up", "General Santos City"), stop("made-up-2", "Atlantis"), stop("agoda-105961", "Camiguin")])],
      });
      const result = await service()(PH, "ip");
      if (!result.ok || result.generatedBy === null) throw new Error("expected the AI's route");
      expect(result.options[0].stops.map((s) => s.place.name)).toEqual(["Siargao Island", "Camiguin"]);
      expect(result.options[0].stops.reduce((sum, s) => sum + s.nights, 0)).toBe(21);
    });

    it("are not named in its text either", async () => {
      askForJson.mockResolvedValue({
        options: [option("Siargao and Davao City", [stop("agoda-18041", "Siargao Island", 11), stop("agoda-105961", "Camiguin", 10)], { summary: "Surf, then the food of Davao City.", chips: ["Surf", "Cotabato City"] })],
      });
      const result = await service()(PH, "ip");
      expect(result.ok && result.options[0]).toMatchObject({ title: "Siargao Island to Camiguin", summary: "Beaches: every stop. Diving & snorkelling: Camiguin.", chips: ["Surf"] });
    });

    it("give a route of our own when nothing else is left", async () => {
      askForJson.mockResolvedValue({ options: [option("Mindanao", [stop("agoda-9360", "Davao City", 11), stop("agoda-18041", "Siargao Island", 10)])] });
      const result = await service()(PH, "ip");
      expect(result).toEqual(ours("no-options"));
      expect(JSON.stringify(result)).not.toContain("Davao");
    });

    it("leave Myanmar with too few places, without asking the AI", async () => {
      expect(await service()({ ...REQUEST, countryCode: "MM" }, "ip")).toEqual({ ok: false, error: "too-few-places" });
      expect(askForJson).not.toHaveBeenCalled();
    });
  });

  describe("the order of the AI's stops", () => {
    const VN: SuggestRequest = { ...REQUEST, countryCode: "VN", startDate: "2027-01-03", endDate: "2027-01-24", interests: ["culture", "food", "nature"], pace: "packed" };
    const route = (title: string, stops: [string, string, number][]) => ({
      title, chips: [], summary: "Hills and towns.", stops: stops.map(([placeId, placeName, nights]) => ({ placeId, placeName, nights })),
    });
    /** As gpt-oss-20b gave it on 29 December 2026: Bình Dương is by Ho Chi Minh City. */
    const TREK = route("High-Altitude Trek", [
      ["agoda-17160", "Sapa", 5], ["agoda-204060", "Ha Giang", 4], ["agoda-221883", "Dong Van", 4], ["agoda-115678", "Bình Dương", 3], ["agoda-16161", "Haiphong", 5],
    ]);
    const CIRCUIT = route("Cultural Circuit", [
      ["agoda-2758", "Hanoi", 4], ["agoda-17245", "Ninh Bình", 3], ["agoda-3738", "Hue", 3], ["agoda-17182", "Hạ Long", 4], ["agoda-13170", "Ho Chi Minh City", 5], ["agoda-17190", "Vung Tau", 2],
    ]);

    it("drops a route round the north of Vietnam with Bình Dương in it, and puts the other in order", async () => {
      askForJson.mockResolvedValue({ options: [TREK, CIRCUIT] });
      const result = await service()(VN, "ip");
      if (!result.ok || result.generatedBy === null) throw new Error("expected the AI's routes");
      expect(result.options.map((o) => o.title)).toEqual(["Cultural Circuit"]);
      expect(result.options[0].stops.map((s) => [s.place.name, s.nights])).toEqual([
        ["Hạ Long", 4], ["Hanoi", 4], ["Ninh Bình", 3], ["Hue", 3], ["Ho Chi Minh City", 5], ["Vung Tau", 2],
      ]);
    });

    it("gives a route of our own when that was the only one", async () => {
      askForJson.mockResolvedValue({ options: [TREK] });
      expect(await service()(VN, "ip")).toEqual(ours("no-options"));
    });
  });

  describe("the live Philippines routes of 29 December 2026", () => {
    const PH: SuggestRequest = { countryCode: "PH", startDate: "2027-01-02", endDate: "2027-01-30", interests: ["diving", "island-hopping", "nature", "surf"], pace: "balanced" };
    const PALAWAN = {
      title: "Palawan Reefs", chips: ["Diving", "Nature"], summary: "Reefs and lagoons.", seasonNote: "January is dry and sunny.",
      stops: [["area-el-nido", "El Nido", 10], ["area-nacpan-beach", "Nacpan Beach", 6], ["area-coron", "Coron", 12]].map(([placeId, placeName, nights]) => ({ placeId, placeName, nights })),
    };
    const VISAYAS = {
      title: "Visayas Surf & Reef Trail", chips: ["Surf", "Diving", "Island hopping"], summary: "Enjoy Cebu's surf breaks and nearby reefs.", seasonNote: "January offers steady surf.",
      stops: [["area-cebu-city", "Cebu City", 5], ["area-mactan-lapu-lapu", "Mactan (Lapu-Lapu)", 5], ["area-moalboal", "Moalboal", 8], ["area-tagbilaran", "Tagbilaran", 4], ["area-panglao", "Panglao", 6]].map(([placeId, placeName, nights]) => ({ placeId, placeName, nights })),
    };
    const routes = async () => {
      askForJson.mockResolvedValue({ options: [PALAWAN, VISAYAS] });
      const result = await service()(PH, "ip");
      if (!result.ok || result.generatedBy === null) throw new Error("expected the AI's routes");
      return result.options;
    };

    it("join a small place to the bigger one, not two full areas; Palawan, with two stops left, is dropped", async () => {
      expect((await routes()).map((o) => o.stops.map((s) => [s.place.name, s.nights]))).toEqual([
        [["Mactan (Lapu-Lapu)", 5], ["Cebu City", 5], ["Moalboal", 8], ["Panglao", 10]],
      ]);
    });

    it("give a route of our own when joining leaves none", async () => {
      askForJson.mockResolvedValue({ options: [PALAWAN] });
      expect(await service()(PH, "ip")).toEqual(ours("no-options"));
    });

    it("don't say Surf, as a chip or in words, where no stop is tagged for it", async () => {
      const [visayas] = await routes();
      expect(visayas.chips).toEqual(["Diving", "Island hopping"]);
      expect(visayas.title).toBe("Mactan (Lapu-Lapu) to Panglao");
      expect(visayas.summary).toBe("Diving & snorkelling: Mactan (Lapu-Lapu), Moalboal and Panglao. Island hopping: stops on 2 islands. Nature & hiking: Moalboal and Panglao. Not matched: Surf.");
    });

    it("say nothing of the weather", async () => {
      expect(JSON.stringify(await routes())).not.toMatch(/season|January|sunny/i);
    });
  });

  describe("a route after its stops are joined", () => {
    const ask = async (request: Partial<SuggestRequest>, stops: [string, number][]) => {
      const list = stops.map(([name, nights]) => {
        const { place } = placeEntries.filter((e) => e.place.name === name).toSorted((a, b) => b.hotelCount - a.hotelCount)[0];
        return { placeId: place.id, placeName: name, nights };
      });
      askForJson.mockResolvedValue({ options: [{ title: "Coast", chips: [], summary: "Beaches.", stops: list }] });
      const result = await service()({ ...REQUEST, startDate: "2027-01-02", endDate: "2027-01-30", ...request }, "ip");
      return result.ok && result.generatedBy !== null ? result.options[0].stops.map((s) => [s.place.name, s.nights]) : result;
    };

    it("keeps the full areas of South Bali", async () => {
      const stops: [string, number][] = [["Seminyak", 9], ["Jimbaran", 9], ["Uluwatu", 10]];
      expect(await ask({ countryCode: "ID", interests: ["beaches", "surf"] }, stops)).toEqual(expect.arrayContaining(stops));
    });

    it("never gives Mactan 15 of 28 nights: Cebu City and Mactan stay two stops", async () => {
      expect(await ask({ countryCode: "PH" }, [["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6], ["Moalboal", 7], ["Panglao", 6]])).toEqual([
        ["Mactan (Lapu-Lapu)", 9], ["Cebu City", 6], ["Moalboal", 7], ["Panglao", 6],
      ]);
    });

    it("is dropped with over half the nights in one stop, joined or not", async () => {
      const PH = { countryCode: "PH", pace: "relaxed" } as const;
      expect(await ask(PH, [["Mactan (Lapu-Lapu)", 15], ["Moalboal", 13]])).toEqual(ours("no-options"));
      expect(await ask(PH, [["El Nido", 10], ["Nacpan Beach", 5], ["Coron", 13]])).toEqual(ours("no-options"));
      expect(await ask(PH, [["El Nido", 10], ["Nacpan Beach", 4], ["Coron", 14]])).toEqual([["El Nido", 14], ["Coron", 14]]);
    });

    it("may have the odd night over in one of two stops", async () => {
      const odd = { countryCode: "PH", pace: "relaxed", endDate: "2027-01-29" } as const;
      expect(await ask(odd, [["El Nido", 14], ["Coron", 13]])).toEqual([["El Nido", 14], ["Coron", 13]]);
      expect(await ask(odd, [["El Nido", 15], ["Coron", 12]])).toEqual(ours("no-options"));
    });
  });

  it("asks the faster model", async () => {
    await service()(REQUEST, "ip");
    expect(askForJson.mock.calls[0][0].fast).toBe(true);
  });

  it("shows a region the model named (Palawan) as its picker, not as a stop", async () => {
    askForJson.mockResolvedValue({
      options: [
        {
          title: "Islands",
          summary: "",
          stops: [
            { placeId: "area-panglao", placeName: "Panglao", nights: 10 },
            { placeId: "agoda-16185", placeName: "Palawan", nights: 11 },
          ],
        },
      ],
    });
    const result = await service()({ ...REQUEST, countryCode: "PH", pace: "relaxed" }, "ip-ph");
    if (!result.ok) throw new Error("expected routes");
    const [panglao, palawan] = result.options[0].stops;
    expect(panglao.picker).toBeUndefined();
    expect(palawan.place.name).toBe("Palawan");
    expect(palawan.picker?.options.map((p) => p.name)).toContain("El Nido");
    expect(palawan.picker?.addable).toBe(false);
  });

  it("sends only the country, month, nights, interests and pace", async () => {
    await service()(REQUEST, "ip");
    const { prompt, instructions, responseSchema } = askForJson.mock.calls[0][0];
    const sent = JSON.parse(prompt);
    expect(Object.keys(sent)).toEqual(["country", "month", "nights", "interests", "pace", "candidates"]);
    expect(sent).toMatchObject({
      country: "Thailand", month: "November 2027", nights: 21,
      interests: ["Beaches", "Diving & snorkelling"], pace: "Balanced",
    });
    expect(sent.candidates).toHaveLength(80);
    expect(instructions).toContain("add up to exactly 21");
    expect(instructions).toContain("3 to 4 stops");
    expect(JSON.stringify(responseSchema)).toContain('"minItems":3');
  });

  it("asks a relaxed pace for 2 to 3 stops, and never more stops than nights", async () => {
    await service()({ ...REQUEST, pace: "relaxed" }, "ip");
    await service()({ ...REQUEST, pace: "packed", endDate: "2027-11-06" }, "ip");
    expect(askForJson.mock.calls[0][0].instructions).toContain("2 to 3 stops");
    expect(askForJson.mock.calls[1][0].instructions).toContain("3 to 3 stops");
  });

  it("caches the same request for 24 hours, for any dates in the same month", async () => {
    const suggest = service();
    const now = Date.parse("2027-01-01T00:00:00Z");
    await suggest(REQUEST, "ip", now);
    await suggest({ ...REQUEST, startDate: "2027-11-05", endDate: "2027-11-26", interests: ["diving", "beaches"] }, "ip", now);
    expect(askForJson).toHaveBeenCalledTimes(1);

    await suggest({ ...REQUEST, pace: "packed" }, "ip", now);
    expect(askForJson).toHaveBeenCalledTimes(2);

    await suggest(REQUEST, "ip2", now + 24 * 3600_000 + 1);
    expect(askForJson).toHaveBeenCalledTimes(3);
  });

  it("makes one AI call for the same request at the same time", async () => {
    const suggest = service();
    await Promise.all([suggest(REQUEST, "a"), suggest(REQUEST, "b")]);
    expect(askForJson).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures", async () => {
    askForJson.mockRejectedValueOnce(new AiError("failed", "500"));
    const suggest = service();
    expect(await suggest(REQUEST, "ip")).toEqual(ours("failed"));
    expect(byAi(await suggest(REQUEST, "ip"))).toBe(true);
  });

  describe("a route of our own instead of the AI's", () => {
    const start = Date.parse("2027-01-01T00:00:00Z");

    it("after 12 seconds, not 30, when Workers AI is slow", async () => {
      vi.useFakeTimers({ now: start });
      try {
        // AbortSignal.timeout doesn't follow fake timers by itself.
        vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
          const controller = new AbortController();
          setTimeout(() => controller.abort(new DOMException("slow", "TimeoutError")), ms);
          return controller.signal;
        });
        const run = vi.fn(() => new Promise(() => {}));
        const store = createMemoryStore();
        const suggest = createSuggestionService({ getProvider: () => createWorkersAiProvider({ ai: { run }, store }), entries: placeEntries, dailyCap: 200, store });
        let answer: unknown;
        const waiting = suggest(REQUEST, "ip").then((result) => (answer = result));
        expect(ROUTES_TIMEOUT_MS).toBe(12_000);
        await vi.advanceTimersByTimeAsync(11_999);
        expect(answer).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        await waiting;
        expect(answer).toEqual(ours("failed"));
        expect(run).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("counts towards no limit: the visitor's minute and day, or everyone's day", async () => {
      const suggest = service(6);
      askForJson.mockRejectedValue(new AiError("failed", "timeout"));
      for (let i = 0; i < 40; i++) expect(await suggest(REQUEST, "ip", start)).toEqual(ours("failed"));
      // Nor when the reply was of no use.
      askForJson.mockResolvedValue({ options: [] });
      for (let i = 0; i < 40; i++) expect(await suggest(REQUEST, "ip", start)).toEqual(ours("no-options"));
      // All five of the minute, and everyone's six, are still there.
      askForJson.mockResolvedValue(GOOD);
      const paces = [14, 15, 16, 17, 18].map((day) => ({ ...REQUEST, endDate: `2027-11-${day}` }));
      for (const request of paces) expect(byAi(await suggest(request, "ip", start))).toBe(true);
      expect(await suggest(REQUEST, "ip", start)).toEqual(ours("busy"));
      expect(byAi(await suggest(REQUEST, "other", start))).toBe(true);
      expect(await suggest({ ...REQUEST, pace: "packed" }, "third", start)).toEqual(ours("busy"));
    });

    it("is not given for Show different ideas, which leaves the routes on screen", async () => {
      askForJson.mockRejectedValue(new AiError("failed", "500"));
      expect(await service()({ ...REQUEST, refresh: 1, avoid: [["phuket", "koh-lanta"]] }, "ip")).toEqual({ ok: false, error: "failed" });
    });
  });

  describe("limits per visitor", () => {
    const start = Date.parse("2027-01-01T00:00:00Z");
    const BUSY = { ok: false, error: "busy" };
    /** Never kept, so it always asks the AI. */
    const NEW: SuggestRequest = { ...REQUEST, refresh: 1, avoid: [["koh-lipe", "koh-lanta"]] };

    it("5 questions to the AI a minute, and 30 a day", async () => {
      const suggest = service();
      for (let i = 0; i < 5; i++) expect((await suggest(NEW, "ip", start)).ok).toBe(true);
      expect(await suggest(NEW, "ip", start + 59_999)).toEqual(BUSY);
      expect((await suggest(NEW, "other", start)).ok).toBe(true);
      for (let i = 1; i <= 25; i++) expect((await suggest(NEW, "ip", start + i * 61_000)).ok).toBe(true);
      expect(await suggest(NEW, "ip", start + 26 * 61_000)).toEqual(BUSY);
      expect(askForJson).toHaveBeenCalledTimes(31);
      expect((await suggest(NEW, "ip", start + 24 * 3600_000)).ok).toBe(true);
    });

    it("kept answers count towards none, and are still given past them", async () => {
      const suggest = service();
      for (let i = 0; i < 100; i++) expect((await suggest(REQUEST, "ip", start)).ok).toBe(true);
      // One of the five was the first of those.
      for (let i = 0; i < 4; i++) expect((await suggest(NEW, "ip", start)).ok).toBe(true);
      expect(await suggest(NEW, "ip", start)).toEqual(BUSY);
      expect((await suggest(REQUEST, "ip", start)).ok).toBe(true);
    });

    it("a question that isn't sent counts towards none", async () => {
      let resting = true;
      const suggest = service(6, { label: "Test AI", askForJson, isResting: () => resting });
      for (let i = 0; i < 10; i++) expect(await suggest(NEW, "a", start)).toEqual({ ok: false, error: "resting" });
      resting = false;
      for (let i = 0; i < 5; i++) expect((await suggest(NEW, "a", start)).ok).toBe(true);
      // Stopped by the visitor's limit, so not taken from everyone's six…
      for (let i = 0; i < 5; i++) expect(await suggest(NEW, "a", start)).toEqual(BUSY);
      expect((await suggest(NEW, "b", start)).ok).toBe(true);
      expect(await suggest(NEW, "c", start)).toEqual(BUSY);
      expect(askForJson).toHaveBeenCalledTimes(6);
    });
  });

  it("stops calling the AI at the daily cap for everyone", async () => {
    const suggest = service(2);
    const now = Date.parse("2027-01-01T00:00:00Z");
    expect((await suggest(REQUEST, "a", now)).ok).toBe(true);
    expect(byAi(await suggest({ ...REQUEST, pace: "relaxed" }, "b", now))).toBe(true);
    expect(await suggest({ ...REQUEST, pace: "packed" }, "c", now)).toEqual(ours("busy"));
    // Cached answers cost nothing, so they are still given.
    expect((await suggest(REQUEST, "d", now)).ok).toBe(true);
    expect(askForJson).toHaveBeenCalledTimes(2);
  });

  it("reports the AI's rate limit as busy", async () => {
    askForJson.mockRejectedValueOnce(new AiError("busy", "429"));
    expect(await service()(REQUEST, "ip")).toEqual(ours("busy"));
  });

  it("gives a route of our own when nothing survives checking", async () => {
    askForJson.mockResolvedValueOnce({ options: [{ title: "x", stops: [{ placeId: "atlantis", nights: 21 }] }] });
    expect(await service()(REQUEST, "ip")).toEqual(ours("no-options"));
  });

  it("does not call the AI where there are too few places", async () => {
    expect(await service()({ ...REQUEST, countryCode: "SG" }, "ip")).toEqual({ ok: false, error: "too-few-places" });
    expect(askForJson).not.toHaveBeenCalled();
  });

  it("is unavailable without a configured provider, or when the AI rejects our key", async () => {
    expect(await service(200, null)(REQUEST, "ip")).toEqual(ours("unavailable"));
    askForJson.mockRejectedValue(new AiError("rejected", "403"));
    expect(await service()(REQUEST, "ip")).toEqual(ours("unavailable"));
  });

  describe("Show different ideas (refresh)", () => {
    const SHOWN = [["phuket", "koh-phi-phi", "koh-lanta"]];
    const REFRESH: SuggestRequest = { ...REQUEST, refresh: 1, avoid: SHOWN };
    const NEW = {
      options: [
        { ...GOOD.options[0], title: "Slow and easy", stops: [{ placeId: "koh-lanta", nights: 7 }, { placeId: "koh-lipe", nights: 7 }, { placeId: "phuket", nights: 7 }] },
      ],
    };

    it("asks the AI again, past the cache, sending the routes already shown", async () => {
      const suggest = service();
      await suggest(REQUEST, "ip");
      askForJson.mockResolvedValue(NEW);
      const result = await suggest(REFRESH, "ip");
      expect(askForJson).toHaveBeenCalledTimes(2);
      expect(JSON.parse(askForJson.mock.calls[1][0].prompt).avoidRoutes).toEqual(SHOWN);
      expect(result.ok && result.options.map((o) => o.title)).toEqual(["Slow and easy"]);
      // The first answer is still cached for everyone else.
      await suggest(REQUEST, "other");
      expect(askForJson).toHaveBeenCalledTimes(2);
    });

    it("drops a repeat of a route already shown, and sends only known place ids", async () => {
      const suggest = service();
      askForJson.mockResolvedValue({ options: [GOOD.options[0], NEW.options[0]] });
      const result = await suggest({ ...REFRESH, avoid: [[...SHOWN[0], "not-a-place"], ["also-unknown"]] }, "ip");
      expect(JSON.parse(askForJson.mock.calls[0][0].prompt).avoidRoutes).toEqual(SHOWN);
      expect(result.ok && result.options.map((o) => o.title)).toEqual(["Slow and easy"]);
    });

    it("counts against both daily limits", async () => {
      const now = Date.parse("2027-01-01T00:00:00Z");
      const suggest = service();
      for (let i = 0; i < 30; i++) await suggest(REFRESH, "ip", now + i * 61_000);
      expect(await suggest(REFRESH, "ip", now + 30 * 61_000)).toEqual({ ok: false, error: "busy" });
      expect(askForJson).toHaveBeenCalledTimes(30);

      const capped = service(1);
      expect((await capped(REQUEST, "a", now)).ok).toBe(true);
      expect(await capped(REFRESH, "b", now)).toEqual({ ok: false, error: "busy" });
    });
  });

  it("builds one cache key per country, month, nights, interests and pace", () => {
    expect(cacheKey(REQUEST, 21)).toBe("TH|2027-11|21|beaches+diving|balanced");
  });
});
