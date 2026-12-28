import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../store";

// The SDK is always mocked here: no test calls Google.
const generateContent = vi.fn();
vi.mock("@google/genai", async (original) => {
  const actual = await original<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: vi.fn(function () {
      return { models: { generateContent } };
    }),
  };
});

const { ApiError, GoogleGenAI } = await import("@google/genai");
const { getAiProvider } = await import("./index");
const { BUSY_WAIT_MS, createGeminiProvider, DEFAULT_GEMINI_MODEL, MAX_BUSY_WAIT_MS } = await import("./gemini");

const KEY = "test-gemini-key-not-real";
const INPUT = { instructions: "rules", prompt: "{}", responseSchema: { type: "object" } };
const apiError = (status: number) => new ApiError({ message: "x", status });
let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(JSON.stringify(log.mock.calls)).not.toContain(KEY);
  expect(JSON.stringify(log.mock.calls)).not.toContain("rules");
  generateContent.mockReset();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("getAiProvider", () => {
  it("uses Cloudflare Workers AI by default, even with a Gemini key", async () => {
    const run = vi.fn().mockResolvedValue({ choices: [{ message: { content: "{}" } }] });
    vi.spyOn(console, "info").mockImplementation(() => {});
    const provider = getAiProvider({ GEMINI_API_KEY: KEY }, { ai: { run }, store: createMemoryStore() });
    expect(provider?.label).toBe("Cloudflare Workers AI");
    await provider!.askForJson(INPUT);
    expect(run).toHaveBeenCalledTimes(1);
    expect(GoogleGenAI).not.toHaveBeenCalled();
  });

  it("never falls back to Gemini where there is no AI binding", () => {
    expect(getAiProvider({ GEMINI_API_KEY: KEY })).toBeNull();
    expect(getAiProvider({ GEMINI_API_KEY: KEY }, { ai: undefined, store: createMemoryStore() })).toBeNull();
  });

  it("uses Gemini when asked to, with the default model", async () => {
    const provider = getAiProvider({ AI_PROVIDER: "gemini", GEMINI_API_KEY: KEY });
    expect(provider?.label).toBe("Google Gemini");
    generateContent.mockResolvedValue({ text: "{}" });
    await provider!.askForJson(INPUT);
    expect(GoogleGenAI).toHaveBeenCalledWith({ apiKey: KEY });
    expect(generateContent.mock.calls[0][0].model).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("uses GEMINI_MODEL when set", async () => {
    generateContent.mockResolvedValue({ text: "{}" });
    await getAiProvider({ AI_PROVIDER: "GEMINI", GEMINI_API_KEY: KEY, GEMINI_MODEL: "other-model" })!.askForJson(INPUT);
    expect(generateContent.mock.calls[0][0].model).toBe("other-model");
  });

  it("returns null for an unknown provider or a missing key", () => {
    expect(getAiProvider({ AI_PROVIDER: "nope", GEMINI_API_KEY: KEY })).toBeNull();
    expect(getAiProvider({ AI_PROVIDER: "gemini" })).toBeNull();
  });
});

describe("Gemini provider", () => {
  const provider = () => createGeminiProvider({ apiKey: KEY });

  it("asks for JSON matching the schema, with a 15-second limit", async () => {
    generateContent.mockResolvedValue({ text: '{"options":[]}' });
    expect(await provider().askForJson(INPUT)).toEqual({ options: [] });
    const { contents, config } = generateContent.mock.calls[0][0];
    expect(contents).toBe("{}");
    expect(config).toMatchObject({
      systemInstruction: "rules",
      responseMimeType: "application/json",
      responseJsonSchema: { type: "object" },
      httpOptions: { timeout: 15_000, retryOptions: { attempts: 1 } },
    });
    expect(config.abortSignal).toBeInstanceOf(AbortSignal);
    await provider().askForJson({ ...INPUT, timeoutMs: 10_000 });
    expect(generateContent.mock.calls[1][0].config.httpOptions.timeout).toBe(10_000);
  });

  it("retries a server error once", async () => {
    generateContent.mockRejectedValueOnce(apiError(503)).mockResolvedValue({ text: "{}" });
    expect(await provider().askForJson(INPUT)).toEqual({});
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("gives up after a second server error", async () => {
    generateContent.mockRejectedValue(apiError(500));
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "failed", code: "500" });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, "rejected"],
    [403, "rejected"],
  ])("does not retry a %s", async (status, kind) => {
    generateContent.mockRejectedValue(apiError(status));
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind, code: String(status) });
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("Gemini request failed", { status, attempt: 1 });
  });

  describe("a rate limit", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const busy = (details = "") => new ApiError({ status: 429, message: details });

    it("waits a little and asks once more", async () => {
      generateContent.mockRejectedValueOnce(busy()).mockResolvedValue({ text: "{}" });
      const answer = provider().askForJson(INPUT);
      await vi.advanceTimersByTimeAsync(BUSY_WAIT_MS - 1);
      expect(generateContent).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await answer).toEqual({});
    });

    it("is busy after a second one, having waited at most 10 seconds", async () => {
      generateContent.mockRejectedValue(busy('{"quotaId": "PerMinutePerProject-FreeTier", "quotaValue": "7", "retryDelay": "48s"}'));
      const answer = expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "busy", code: "429" });
      await vi.advanceTimersByTimeAsync(MAX_BUSY_WAIT_MS);
      await answer;
      expect(generateContent).toHaveBeenCalledTimes(2);
      expect(log).toHaveBeenCalledWith("Gemini request failed", { status: 429, attempt: 1, quota: "PerMinutePerProject-FreeTier", limit: "7" });
    });

    it("doesn't ask again when the day's quota is used", async () => {
      generateContent.mockRejectedValue(busy('{"quotaId": "RequestsPerDayPerProject"}'));
      await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "busy" });
      expect(generateContent).toHaveBeenCalledTimes(1);
    });
  });

  it("does not retry a timeout", async () => {
    generateContent.mockRejectedValue(new DOMException("slow", "TimeoutError"));
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "failed", code: "TimeoutError" });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["empty", { text: undefined }, "empty-reply"],
    ["not JSON", { text: "Sure! Here are" }, "invalid-json"],
  ])("fails on a reply that is %s", async (_, reply, code) => {
    generateContent.mockResolvedValue(reply);
    await expect(provider().askForJson(INPUT)).rejects.toMatchObject({ kind: "failed", code });
  });
});
