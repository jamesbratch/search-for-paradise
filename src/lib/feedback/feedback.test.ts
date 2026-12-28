import { readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/feedback/route";
import { platform } from "@/lib/platform";
import type { Database } from "../accounts/database";
import { sendFeedbackEmail } from "../accounts/email";
import { browserType, pagePath } from "./details";
import { createFeedback, deleteOldFeedback, type Feedback, MAX_A_DAY, MAX_EMAILS_A_DAY } from "./service";

vi.mock("@/lib/platform", () => ({ platform: { feedback: null, allow: vi.fn() } }));
const mocked = platform as unknown as { feedback: ReturnType<typeof createFeedback> | null; allow: ReturnType<typeof vi.fn> };

const SITE = "http://localhost:3001";
const BODY = { tryingTo: "", message: "The map jumps.", email: "", rating: null, page: "/trip", browser: "Chrome 161 on Mac", leaveEmpty: "" };
let mf: Miniflare;
let db: Database;
const deliver = vi.fn<(feedback: Feedback, isLast: boolean) => Promise<void>>();
const rows = async () => (await db.prepare("SELECT * FROM feedback ORDER BY created").all<Record<string, unknown>>()).results;
const send = (body: object, origin = SITE) =>
  POST(new Request(`${SITE}/api/feedback`, { method: "POST", headers: { origin, "cf-connecting-ip": "203.0.113.5" }, body: JSON.stringify({ ...BODY, ...body }) }));

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: "export default {}", d1Databases: { DB: "test" }, cf: false }));
  db = (await mf.getD1Database("DB")) as unknown as Database;
  const sql = readFileSync("migrations/0002_feedback.sql", "utf8").replace(/^\s*--.*$/gm, "");
  await db.batch(sql.split(";").filter((s) => s.trim()).map((s) => db.prepare(s)));
});
afterAll(() => mf.dispose());
beforeEach(async () => {
  await db.prepare("DELETE FROM feedback").run();
  deliver.mockReset().mockResolvedValue(undefined);
  mocked.allow.mockReset().mockResolvedValue(true);
  mocked.feedback = createFeedback({ db, deliver });
});

describe("POST /api/feedback", () => {
  it("stores and emails the answers, and nothing about who sent them", async () => {
    expect((await send({ tryingTo: "Plan Lombok", email: " ann@example.com ", rating: 4, page: "/shared/secret-token" })).status).toBe(200);
    const [row] = await rows();
    expect(row).toEqual({
      id: expect.any(String),
      created: expect.any(String),
      message: "Trying to: Plan Lombok\n\nThe map jumps.",
      rating: 4,
      page_path: "/shared/…",
      browser: "Chrome 161 on Mac",
      email: "ann@example.com",
    });
    expect(deliver).toHaveBeenCalledOnce();
  });

  it("needs only the message", async () => {
    expect((await send({})).status).toBe(200);
    expect((await rows())[0]).toMatchObject({ message: "The map jumps.", rating: null, email: null });
  });

  it.each([
    ["no message", { message: "  " }],
    ["a message too long", { message: "x".repeat(4001) }],
    ["a bad address", { email: "ann" }],
    ["a rating of 6", { rating: 6 }],
    ["a page elsewhere", { page: "https://example.com" }],
    ["far too much", { other: "x".repeat(50_000) }],
  ])("refuses %s", async (_, body) => {
    expect((await send(body)).status).toBe(400);
    expect(await rows()).toEqual([]);
  });

  it("thanks a robot and keeps nothing", async () => {
    expect((await send({ leaveEmpty: "http://spam.example" })).status).toBe(200);
    expect(await rows()).toEqual([]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("takes them only from our pages, within the limit, where there is a database", async () => {
    expect((await send({}, "https://elsewhere.example")).status).toBe(403);
    mocked.allow.mockResolvedValue(false);
    expect((await send({})).status).toBe(429);
    expect(mocked.allow).toHaveBeenCalledWith("feedback", "203.0.113.5");
    mocked.allow.mockResolvedValue(true);
    mocked.feedback = null;
    expect((await send({})).status).toBe(404);
  });

  it("is stored even when the email fails", async () => {
    deliver.mockRejectedValue(new Error("down"));
    expect((await send({})).status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it("stops emailing, then storing, in a flood", async () => {
    const fill = (n: number) =>
      db.batch(Array.from({ length: n }, () => db.prepare("INSERT INTO feedback (id, created, message, page_path, browser) VALUES (?, ?, 'x', '/', 'x')").bind(crypto.randomUUID(), new Date().toISOString())));
    await fill(MAX_EMAILS_A_DAY - 1);
    await send({});
    expect(deliver.mock.calls.map(([, isLast]) => isLast)).toEqual([true]);
    expect((await send({})).status).toBe(200);
    expect(deliver).toHaveBeenCalledOnce();
    await fill(MAX_A_DAY - MAX_EMAILS_A_DAY - 1);
    expect((await send({})).status).toBe(429);
    expect(await rows()).toHaveLength(MAX_A_DAY);
  });
});

it("deletes feedback after 12 months", async () => {
  for (const created of ["2026-12-27T00:00:00.000Z", "2026-12-29T00:00:00.000Z"]) {
    await createFeedback({ db, deliver, now: () => new Date(created) }).submit({ message: "x", rating: null, page: "/", browser: "x", email: null });
  }
  await deleteOldFeedback(db, new Date("2027-12-28T00:00:00Z"));
  expect((await rows()).map((r) => r.created)).toEqual(["2026-12-29T00:00:00.000Z"]);
});

it("emails us, with replies to the person only if they gave an address", async () => {
  const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({}));
  vi.stubGlobal("fetch", fetched);
  const feedback = { message: "The map jumps.", rating: 4, page: "/trip", browser: "Safari 27 on iPhone", email: "ann@example.com" };
  await sendFeedbackEmail("key", feedback, false);
  await sendFeedbackEmail("key", { ...feedback, email: null, rating: null }, true);
  vi.unstubAllGlobals();
  const [first, last] = fetched.mock.calls.map(([, init]) => JSON.parse(init.body as string));
  expect(first).toMatchObject({ to: ["hello@searchforparadise.com"], reply_to: "ann@example.com", subject: "Feedback on /trip (4/5)" });
  expect(first.text).toContain("Safari 27 on iPhone");
  expect(last).not.toHaveProperty("reply_to");
  expect(last.text).toContain("today’s last");
});

describe("what goes with it", () => {
  it("leaves out a trip's details and a share link's secret", () => {
    expect(pagePath("/trip?start=2027-03-01&stops=phuket:4")).toBe("/trip");
    expect(pagePath("/shared/abc123")).toBe("/shared/…");
    expect(pagePath("/")).toBe("/");
  });
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", "Safari 27 on iPhone"],
    ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Mobile Safari/537.36", "Chrome 161 on Android"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Safari/537.36 Edg/161.0.0.0", "Edge 161 on Windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0", "Firefox 150 on Mac"],
    ["curl/8", "Another browser"],
  ])("names %s", (userAgent, name) => expect(browserType(userAgent)).toBe(name));
});
