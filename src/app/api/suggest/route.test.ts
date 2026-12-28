import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The AI is always mocked here.
const askForJson = vi.fn();
vi.mock("@/lib/ai", async (original) => ({
  ...(await original<typeof import("@/lib/ai")>()),
  getAiProvider: () => ({ label: "Test AI", askForJson }),
}));

const BODY = {
  countryCode: "TH",
  startDate: "2027-11-03",
  endDate: "2027-11-24",
  interests: ["beaches", "diving"],
  pace: "balanced",
};
const GOOD = {
  options: [{
    title: "Andaman",
    summary: "",
    seasonNote: null,
    stops: [{ placeId: "phuket", nights: 10 }, { placeId: "krabi-ao-nang", nights: 11 }],
  }],
};

let POST: typeof import("./route").POST;
let AiError: typeof import("@/lib/ai").AiError;
const post = async (body: unknown, ip = "1.1.1.1") => {
  const response = await POST(
    new NextRequest("http://localhost/api/suggest", {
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
  askForJson.mockResolvedValue(GOOD);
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

describe("POST /api/suggest", () => {
  it("returns routes", async () => {
    const { status, json } = await post(BODY);
    expect(status).toBe(200);
    expect(json.generatedBy).toBe("Test AI");
    expect(json.options[0].stops.map((s: { place: { id: string }; nights: number }) => [s.place.id, s.nights])).toEqual([
      ["phuket", 10], ["krabi-ao-nang", 11],
    ]);
  });

  it.each([
    ["not JSON", "{"],
    ["an unknown country", { ...BODY, countryCode: "FR" }],
    ["no interests", { ...BODY, interests: [] }],
    ["five interests", { ...BODY, interests: ["beaches", "diving", "food", "surf", "budget"] }],
    ["an unknown interest", { ...BODY, interests: ["golf"] }],
    ["a repeated interest", { ...BODY, interests: ["food", "food"] }],
    ["an unknown pace", { ...BODY, pace: "slow" }],
    ["one night", { ...BODY, endDate: "2027-11-04" }],
    ["over 60 nights", { ...BODY, endDate: "2028-01-05" }],
    ["a past arrival", { ...BODY, startDate: "2027-01-01", endDate: "2027-01-08" }],
    ["personal details", { ...BODY, adults: 2 }],
  ])("rejects %s", async (_, body) => {
    expect((await post(body)).status).toBe(400);
    expect(askForJson).not.toHaveBeenCalled();
  });

  it("says busy, with Retry-After, on the AI's 429", async () => {
    askForJson.mockRejectedValue(new AiError("busy", "429"));
    const { status, json, response } = await post(BODY);
    expect([status, json.error, response.headers.get("Retry-After")]).toEqual([429, "busy", "60"]);
  });

  it("says busy after asking the AI 5 times in a minute, but gives kept answers up to 60", async () => {
    for (let i = 0; i < 5; i++) expect((await post({ ...BODY, endDate: `2027-11-2${i}` })).status).toBe(200);
    expect((await post({ ...BODY, pace: "packed" })).status).toBe(429);
    for (let i = 7; i <= 60; i++) expect((await post({ ...BODY, endDate: "2027-11-20" })).status).toBe(200);
    expect((await post({ ...BODY, endDate: "2027-11-20" })).status).toBe(429);
    expect(askForJson).toHaveBeenCalledTimes(5);
  });

  it("respects SUGGEST_DAILY_CAP", async () => {
    vi.stubEnv("SUGGEST_DAILY_CAP", "1");
    vi.resetModules();
    ({ POST } = await import("./route"));
    expect((await post(BODY)).status).toBe(200);
    expect((await post({ ...BODY, pace: "packed" }, "2.2.2.2")).status).toBe(429);
  });

  it("reports a friendly error when no option survives", async () => {
    askForJson.mockResolvedValue({ options: [] });
    expect(await post(BODY)).toMatchObject({ status: 502, json: { error: "no-options" } });
  });

  it("reports other failures", async () => {
    askForJson.mockRejectedValue(new AiError("failed", "500"));
    expect(await post(BODY)).toMatchObject({ status: 503, json: { error: "failed" } });
  });

  it("tells a lasting failure (a rejected key) from one worth trying again", async () => {
    askForJson.mockRejectedValue(new AiError("rejected", "403"));
    expect(await post(BODY)).toMatchObject({ status: 501, json: { error: "unavailable" } });
  });

  it("allows at most 3 refreshes, each with the routes to avoid", async () => {
    const avoid = [["koh-lanta", "koh-lipe"]];
    expect((await post({ ...BODY, refresh: 3, avoid })).status).toBe(200);
    expect((await post({ ...BODY, refresh: 4, avoid })).status).toBe(400);
    expect((await post({ ...BODY, refresh: 1 })).status).toBe(400);
    expect((await post({ ...BODY, avoid })).status).toBe(400);
    expect((await post({ ...BODY, refresh: 1, avoid: [["<script>"]] })).status).toBe(400);
  });
});
