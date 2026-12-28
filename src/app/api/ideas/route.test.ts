import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The AI is always mocked here.
const askForJson = vi.fn();
vi.mock("@/lib/ai", async (original) => ({
  ...(await original<typeof import("@/lib/ai")>()),
  getAiProvider: () => ({ label: "Test AI", askForJson }),
}));

const TEXT = "I'd like to go to Siargao Island, can you suggest other places I can go";
const NEAR = { anchorIds: ["agoda-18041"], countryCode: null, days: null, month: null, interests: [] };
const WORDS = { mentions: [{ written: "Siargao Island", name: "Siargao" }], country: "PH", days: null, month: null, interests: [] };
const REASONS = { reasons: [{ placeId: "area-pacifico", reason: "Quiet surf village." }, { placeId: "phuket", reason: "Beaches." }] };

let POST: typeof import("./route").POST;
let AiError: typeof import("@/lib/ai").AiError;
const post = async (body: unknown, ip = "1.1.1.1") => {
  const response = await POST(
    new NextRequest("http://localhost/api/ideas", {
      method: "POST",
      headers: { "cf-connecting-ip": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  return { status: response.status, json: await response.json(), response };
};

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2027-01-10T10:00:00Z") });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  askForJson.mockResolvedValue(WORDS);
  // Never the real flight API.
  vi.stubEnv("TRAVELPAYOUTS_TOKEN", "");
  vi.resetModules();
  ({ POST } = await import("./route"));
  // The same copy as the route's, after the reset.
  ({ AiError } = await import("@/lib/ai"));
});
afterEach(() => {
  askForJson.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("POST /api/ideas", () => {
  it("says what it understood, then suggests places of ours", async () => {
    const words = await post({ text: TEXT });
    expect(words.status).toBe(200);
    expect(words.json.understood.anchors.map((p: { id: string }) => p.id)).toEqual(["agoda-18041"]);
    askForJson.mockResolvedValue(REASONS);
    const { status, json } = await post({ ...NEAR, interests: [["surf"]] });
    expect(status).toBe(200);
    const ids = json.ideas.map((i: { place: { id: string } }) => i.place.id);
    expect(ids[0]).toBe("area-pacifico");
    expect(json.ideas[0].reason).toBe("Quiet surf village");
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(ids).not.toContain("phuket");
  });

  it.each([
    ["not JSON", "{"],
    ["too short", { text: " a " }],
    ["over 200 characters", { text: "a".repeat(201) }],
    ["words and choices together", { ...NEAR, text: TEXT }],
    ["a place we don't have", { ...NEAR, anchorIds: ["agoda-1"] }],
    ["nothing to search near", { ...NEAR, anchorIds: [] }],
    ["an unknown interest", { ...NEAR, interests: [["golf"]] }],
  ])("400 for %s, without asking the AI", async (_, body) => {
    expect((await post(body)).status).toBe(400);
    expect(askForJson).not.toHaveBeenCalled();
  });

  it("after asking the AI five times in a minute answers without the AI, and refuses only after sixty", async () => {
    askForJson.mockResolvedValue({ reasons: [] });
    const surf = (days: number) => post({ ...NEAR, interests: [["surf"]], days });
    for (let i = 1; i <= 5; i++) expect((await surf(i)).status).toBe(200);
    expect(askForJson).toHaveBeenCalledTimes(5);
    const sixth = await surf(6);
    expect([sixth.status, sixth.json.generatedBy, sixth.json.ideas[0].place.id]).toEqual([200, null, "area-pacifico"]);
    expect((await post({ text: "Ubud, busy fun" })).json.understood.interests).toEqual([["nightlife"]]);
    expect(askForJson).toHaveBeenCalledTimes(5);
    // Quick ones say there may be more.
    expect((await post({ ...NEAR, quick: true })).json).toMatchObject({ generatedBy: null, more: true });
    expect(askForJson).toHaveBeenCalledTimes(5);
    for (let i = 9; i <= 60; i++) expect((await post({ text: TEXT })).status).toBe(200);
    const last = await post({ text: TEXT });
    expect([last.status, last.response.headers.get("retry-after")]).toEqual([429, "60"]);
  });

  it("says what the AI's failure was only when there is nothing to show", async () => {
    askForJson.mockRejectedValue(new AiError("rejected", "403"));
    expect((await post({ text: "warm and sunny" })).status).toBe(501);
    askForJson.mockRejectedValue(new AiError("failed", "500"));
    expect((await post({ text: "warm and sunny" })).status).toBe(503);
    expect((await post(NEAR)).status).toBe(200);
  });

  it("never logs the traveller's words", async () => {
    askForJson.mockRejectedValue(new Error("warm and sunny near Siargao"));
    await post({ text: "warm and sunny" });
    await post({ text: TEXT });
    const logged = [console.info, console.error].flatMap((f) => vi.mocked(f).mock.calls);
    expect(JSON.stringify(logged)).not.toMatch(/Siargao|sunny/);
  });
});
