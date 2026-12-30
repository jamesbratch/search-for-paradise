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
/** "Show different ideas": the routes on screen stay, so it gets no route of our own. */
const AGAIN = { ...BODY, refresh: 1, avoid: [["koh-lanta", "koh-lipe"]] };
const GOOD = {
  options: [{
    title: "Andaman",
    summary: "",
    stops: [{ placeId: "phuket", nights: 6 }, { placeId: "krabi-ao-nang", nights: 7 }, { placeId: "koh-lipe", nights: 8 }],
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
      ["phuket", 6], ["krabi-ao-nang", 7], ["koh-lipe", 8],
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

  it.each([
    ["busy", "429", "busy"],
    ["failed", "timeout", "failed"],
    ["failed", "500", "failed"],
    ["rejected", "403", "unavailable"],
  ] as const)("gives a route of our own when the AI is %s (%s)", async (kind, code, because) => {
    askForJson.mockRejectedValue(new AiError(kind, code));
    const { status, json } = await post(BODY);
    expect([status, json.generatedBy, json.because, json.options.length]).toEqual([200, null, because, 1]);
    const { stops } = json.options[0] as { stops: { nights: number; place: { countryCode: string } }[] };
    expect(stops.reduce((sum, s) => sum + s.nights, 0)).toBe(21);
    expect(stops.every((s) => s.place.countryCode === "TH")).toBe(true);
  });

  it("says busy, with Retry-After, on the AI's 429 to Show different ideas", async () => {
    askForJson.mockRejectedValue(new AiError("busy", "429"));
    const { status, json, response } = await post(AGAIN);
    expect([status, json.error, response.headers.get("Retry-After")]).toEqual([429, "busy", "60"]);
  });

  it("stops asking the AI after 5 times in a minute, but answers up to 60", async () => {
    for (let i = 0; i < 5; i++) expect((await post({ ...BODY, endDate: `2027-11-2${i}` })).status).toBe(200);
    expect((await post({ ...BODY, pace: "packed" })).json).toMatchObject({ generatedBy: null, because: "busy" });
    for (let i = 7; i <= 60; i++) expect((await post({ ...BODY, endDate: "2027-11-20" })).status).toBe(200);
    expect((await post({ ...BODY, endDate: "2027-11-20" })).status).toBe(429);
    expect(askForJson).toHaveBeenCalledTimes(5);
  });

  it("respects SUGGEST_DAILY_CAP", async () => {
    vi.stubEnv("SUGGEST_DAILY_CAP", "1");
    vi.resetModules();
    ({ POST } = await import("./route"));
    expect((await post(BODY)).status).toBe(200);
    expect((await post({ ...BODY, pace: "packed" }, "2.2.2.2")).json).toMatchObject({ generatedBy: null, because: "busy" });
  });

  it("reports a friendly error when no option survives, for Show different ideas", async () => {
    askForJson.mockResolvedValue({ options: [] });
    expect(await post(AGAIN)).toMatchObject({ status: 502, json: { error: "no-options" } });
  });

  it("reports other failures of Show different ideas", async () => {
    askForJson.mockRejectedValue(new AiError("failed", "500"));
    expect(await post(AGAIN)).toMatchObject({ status: 503, json: { error: "failed" } });
  });

  it("tells a lasting failure (a rejected key) from one worth trying again", async () => {
    askForJson.mockRejectedValue(new AiError("rejected", "403"));
    expect(await post(AGAIN)).toMatchObject({ status: 501, json: { error: "unavailable" } });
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
