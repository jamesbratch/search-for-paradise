import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const { createGeminiProvider, DEFAULT_GEMINI_MODEL } = await import("./gemini");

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
  it("uses Gemini by default, with the default model", async () => {
    const provider = getAiProvider({ GEMINI_API_KEY: KEY });
    expect(provider?.label).toBe("Google Gemini");
    generateContent.mockResolvedValue({ text: "{}" });
    await provider!.suggestRoutes(INPUT);
    expect(GoogleGenAI).toHaveBeenCalledWith({ apiKey: KEY });
    expect(generateContent.mock.calls[0][0].model).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("uses GEMINI_MODEL when set", async () => {
    generateContent.mockResolvedValue({ text: "{}" });
    await getAiProvider({ AI_PROVIDER: "GEMINI", GEMINI_API_KEY: KEY, GEMINI_MODEL: "other-model" })!.suggestRoutes(INPUT);
    expect(generateContent.mock.calls[0][0].model).toBe("other-model");
  });

  it("returns null for an unknown provider or a missing key", () => {
    expect(getAiProvider({ AI_PROVIDER: "nope", GEMINI_API_KEY: KEY })).toBeNull();
    expect(getAiProvider({})).toBeNull();
  });
});

describe("Gemini provider", () => {
  const provider = () => createGeminiProvider({ apiKey: KEY });

  it("asks for JSON matching the schema, with a 15-second limit", async () => {
    generateContent.mockResolvedValue({ text: '{"options":[]}' });
    expect(await provider().suggestRoutes(INPUT)).toEqual({ options: [] });
    const { contents, config } = generateContent.mock.calls[0][0];
    expect(contents).toBe("{}");
    expect(config).toMatchObject({
      systemInstruction: "rules",
      responseMimeType: "application/json",
      responseJsonSchema: { type: "object" },
      httpOptions: { timeout: 15_000, retryOptions: { attempts: 1 } },
    });
    expect(config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("retries a server error once", async () => {
    generateContent.mockRejectedValueOnce(apiError(503)).mockResolvedValue({ text: "{}" });
    expect(await provider().suggestRoutes(INPUT)).toEqual({});
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("gives up after a second server error", async () => {
    generateContent.mockRejectedValue(apiError(500));
    await expect(provider().suggestRoutes(INPUT)).rejects.toMatchObject({ kind: "failed", code: "500" });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, "rejected"],
    [403, "rejected"],
    [429, "busy"],
  ])("does not retry a %s", async (status, kind) => {
    generateContent.mockRejectedValue(apiError(status));
    await expect(provider().suggestRoutes(INPUT)).rejects.toMatchObject({ kind, code: String(status) });
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("Gemini request failed", { status, attempt: 1 });
  });

  it("does not retry a timeout", async () => {
    generateContent.mockRejectedValue(new DOMException("slow", "TimeoutError"));
    await expect(provider().suggestRoutes(INPUT)).rejects.toMatchObject({ kind: "failed", code: "TimeoutError" });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["empty", { text: undefined }, "empty-reply"],
    ["not JSON", { text: "Sure! Here are" }, "invalid-json"],
  ])("fails on a reply that is %s", async (_, reply, code) => {
    generateContent.mockResolvedValue(reply);
    await expect(provider().suggestRoutes(INPUT)).rejects.toMatchObject({ kind: "failed", code });
  });
});
