import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore, type Store } from "../store";
import { CAPACITY_WAIT_MS, createWorkersAiProvider, DAILY_NEURONS, FAST_WORKERS_AI_MODEL, nextReset, NEURONS_A_REQUEST, TIMEOUT_MS, WORKERS_AI_MODEL, type WorkersAi } from "./workers-ai";

const NOON = Date.parse("2027-01-10T12:00:00Z");
const MIDNIGHT = Date.parse("2027-01-11T00:00:00Z");
const INPUT = { instructions: "rules", prompt: "secret words", responseSchema: { type: "object" } };
const reply = (content: unknown, usage: object = { prompt_tokens: 1000, completion_tokens: 500, neurons: 66 }, finish_reason = "stop") => ({
  choices: [{ message: { content }, finish_reason }],
  usage,
});
const upstream = (message: string) => Object.assign(new Error(message), { name: "InferenceUpstreamError" });
const USED_UP = upstream("3036: You have used up your daily free allocation of 10,000 neurons.");

let run: ReturnType<typeof vi.fn<WorkersAi["run"]>>;
let store: Store;
let info: ReturnType<typeof vi.spyOn>;
let log: ReturnType<typeof vi.spyOn>;
const provider = () => createWorkersAiProvider({ ai: { run }, store });
const neuronsToday = () => (info.mock.calls.at(-1)?.[1] as { neuronsToday: number }).neuronsToday;

beforeEach(() => {
  // AbortSignal.timeout doesn't follow fake timers by itself.
  vi.useFakeTimers({ now: NOON });
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("slow", "TimeoutError")), ms);
    return controller.signal;
  });
  run = vi.fn<WorkersAi["run"]>();
  store = createMemoryStore();
  info = vi.spyOn(console, "info").mockImplementation(() => {});
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(JSON.stringify([info.mock.calls, log.mock.calls])).not.toMatch(/rules|secret words/);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Workers AI provider", () => {
  it("asks the model for JSON matching the schema", async () => {
    run.mockResolvedValue(reply('{"options":[]}'));
    expect(await provider().askForJson(INPUT)).toEqual({ options: [] });
    const [model, input, options] = run.mock.calls[0];
    expect(model).toBe(WORKERS_AI_MODEL.id);
    expect(model).toBe("@cf/openai/gpt-oss-120b");
    expect(input).toMatchObject({
      messages: [{ role: "system", content: "rules" }, { role: "user", content: "secret words" }],
      response_format: { type: "json_schema", json_schema: { schema: { type: "object" } } },
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("asks gpt-oss-20b when a fast answer is wanted, and counts its own Neurons", async () => {
    run.mockResolvedValue(reply("{}", { prompt_tokens: 1000, completion_tokens: 1000 }));
    await provider().askForJson({ ...INPUT, fast: true });
    expect(run.mock.calls[0][0]).toBe("@cf/openai/gpt-oss-20b");
    expect(info.mock.calls.at(-1)?.[1]).toMatchObject({ model: FAST_WORKERS_AI_MODEL.id, neurons: 45.5 });
  });

  it("gives up after 12 seconds, even if the binding doesn't", async () => {
    run.mockReturnValue(new Promise(() => {}));
    const answer = expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "failed", code: "timeout" });
    expect(TIMEOUT_MS).toBe(12_000);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(log).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await answer;
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps to a request's own limit, a second try included", async () => {
    run.mockRejectedValueOnce(upstream("3040: Out of capacity")).mockReturnValue(new Promise(() => {}));
    const answer = expect(provider().askForJson({ ...INPUT, timeoutMs: 10_000 })).rejects.toMatchObject({ kind: "failed", code: "timeout" });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(run).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await answer;
  });

  it("asks once more after a passing failure", async () => {
    run.mockRejectedValueOnce(upstream("something broke")).mockResolvedValue(reply("{}"));
    expect(await provider().askForJson(INPUT)).toEqual({});
    run.mockReset().mockRejectedValue(upstream("something broke"));
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "failed", code: "InferenceUpstreamError" });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("waits a little when Cloudflare is out of capacity, then is busy, not resting", async () => {
    run.mockRejectedValue(upstream("3040: Capacity temporarily exceeded, please try again."));
    const answer = expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "busy", code: "3040" });
    await vi.advanceTimersByTimeAsync(CAPACITY_WAIT_MS - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await answer;
    expect(provider().isResting!(Date.now())).toBe(false);
  });

  it("doesn't ask again when that can't help", async () => {
    run.mockRejectedValue(upstream("5007: No such model"));
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "rejected", code: "5007" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["empty", reply(null), "empty-reply"],
    ["missing", null, "empty-reply"],
    ["not JSON", reply("Sure! Here"), "invalid-json"],
    ["cut off", reply('{"options":[', {}, "length"), "cut-off"],
  ])("fails on a reply that is %s", async (_, value, code) => {
    run.mockResolvedValue(value);
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "failed", code });
  });
});

describe("the day's Neurons", () => {
  it("are added up and logged, from tokens when the reply doesn't say", async () => {
    run.mockResolvedValueOnce(reply("{}")).mockResolvedValue(reply("{}", { prompt_tokens: 1000, completion_tokens: 500 }));
    await provider().askForJson(INPUT);
    expect(neuronsToday()).toBe(66);
    await provider().askForJson(INPUT);
    expect(neuronsToday()).toBe(131.9);
  });

  it("count a request that timed out", async () => {
    run.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(reply("{}"));
    const answer = expect(provider().askForJson(INPUT)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    await answer;
    await provider().askForJson(INPUT);
    expect(neuronsToday()).toBe(NEURONS_A_REQUEST + 66);
  });

  it("stop us before the allocation is gone, until 00:00 UTC", async () => {
    run.mockResolvedValue(reply("{}", { neurons: DAILY_NEURONS - NEURONS_A_REQUEST }));
    await provider().askForJson(INPUT);
    expect(provider().isResting!(NOON)).toBe(false);
    run.mockResolvedValue(reply("{}", { neurons: 1 }));
    await provider().askForJson(INPUT);
    expect(provider().isResting!(MIDNIGHT - 1)).toBe(true);
    expect(provider().isResting!(MIDNIGHT)).toBe(false);
  });

  it("rest until 00:00 UTC once Cloudflare says they are used up, whatever we counted", async () => {
    run.mockRejectedValue(USED_UP);
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "resting", code: "3036" });
    expect(run).toHaveBeenCalledTimes(1);
    expect(provider().isResting!(MIDNIGHT - 1)).toBe(true);
    expect(provider().isResting!(MIDNIGHT)).toBe(false);
  });

  it("don't rest a whole new day for an answer about the last one", async () => {
    vi.setSystemTime(MIDNIGHT + 60_000);
    run.mockRejectedValue(USED_UP);
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "busy" });
    expect(provider().isResting!(Date.now())).toBe(false);
  });

  it("start again at 00:00 UTC", () => {
    expect([nextReset(NOON), nextReset(MIDNIGHT - 1), nextReset(MIDNIGHT)]).toEqual([MIDNIGHT, MIDNIGHT, MIDNIGHT + 86_400_000]);
  });
});
