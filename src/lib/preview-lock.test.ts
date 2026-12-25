import { describe, expect, it } from "vitest";
import { createLoginGuard, LOCKOUT_MS, MAX_FAILED_LOGINS, previewLock, withNoIndex } from "./preview-lock";
import { createMemoryStore } from "./store";

const PASSWORD = "correct: horse é";
const basic = (login: string) => `Basic ${Buffer.from(login).toString("base64")}`;

function setUp() {
  let time = 1_000_000;
  const guard = createLoginGuard(createMemoryStore(), () => time);
  const ask = (authorization: string | null, visitor = "1.1.1.1", password: string | undefined = PASSWORD) =>
    previewLock({ authorization, visitor, password, guard });
  return { ask, wait: (ms: number) => (time += ms) };
}

describe("previewLock", () => {
  it("is shut when no password is set, whatever is sent", async () => {
    const guard = createLoginGuard(createMemoryStore());
    for (const password of [undefined, ""]) {
      for (const authorization of [null, basic("a:"), basic("a:undefined"), basic(":")]) {
        const answer = await previewLock({ authorization, visitor: "1.1.1.1", password, guard });
        expect(answer?.status).toBe(503);
        expect(await answer?.text()).toBe("Preview not configured");
        expect(answer?.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      }
    }
  });

  it("is open without a password only where that is allowed (npm run dev)", async () => {
    const guard = createLoginGuard(createMemoryStore());
    const local = { authorization: null, visitor: "local", openWithoutPassword: true, guard };
    expect(await previewLock({ ...local, password: undefined })).toBeNull();
    expect((await previewLock({ ...local, password: PASSWORD }))?.status).toBe(401);
  });

  it("lets the password in with any username, colons and accents included", async () => {
    const { ask } = setUp();
    for (const user of ["", "me", "someone@example.com"]) expect(await ask(basic(`${user}:${PASSWORD}`))).toBeNull();
    expect(await ask(basic(`me:${PASSWORD}`).replace("Basic", "basic"))).toBeNull();
  });

  it("asks for a login when there is none, without counting it", async () => {
    const { ask } = setUp();
    for (let i = 0; i < MAX_FAILED_LOGINS * 3; i++) {
      const answer = await ask(i % 2 ? null : "Bearer abc");
      expect(answer?.status).toBe(401);
      expect(answer?.headers.get("www-authenticate")).toMatch(/^Basic realm=/);
      expect(answer?.headers.get("cache-control")).toBe("no-store");
    }
    expect(await ask(basic(`me:${PASSWORD}`))).toBeNull();
  });

  it("refuses wrong passwords", async () => {
    const wrong = ["me:", "me:correct", `me:${PASSWORD} `, `me:${PASSWORD.toUpperCase()}`, PASSWORD, "no colon"];
    for (const login of wrong) expect((await setUp().ask(basic(login)))?.status, login).toBe(401);
    expect((await setUp().ask("Basic %%%"))?.status).toBe(401);
  });

  it("locks an address out after too many, even with the right password, then lets it back", async () => {
    const { ask, wait } = setUp();
    for (let i = 1; i < MAX_FAILED_LOGINS; i++) expect((await ask(basic("me:guess")))?.status).toBe(401);
    expect(await ask(basic(`me:${PASSWORD}`))).toBeNull(); // not locked yet

    const last = await ask(basic("me:guess"));
    expect(last?.status).toBe(429);
    expect(last?.headers.get("retry-after")).toBe("900");
    expect((await ask(basic(`me:${PASSWORD}`)))?.status).toBe(429);
    expect(await ask(basic(`me:${PASSWORD}`), "2.2.2.2")).toBeNull(); // others are not affected

    wait(LOCKOUT_MS);
    expect(await ask(basic(`me:${PASSWORD}`))).toBeNull();
  });

  it("stays shut when wrong passwords can't be counted", async () => {
    const broken = () => Promise.reject(new Error("down"));
    const guard = { isLocked: broken, failed: broken };
    for (const login of [`me:${PASSWORD}`, "me:guess"]) {
      const answer = await previewLock({ authorization: basic(login), visitor: "1.1.1.1", password: PASSWORD, guard });
      expect(answer?.status).toBe(503);
    }
  });
});

describe("withNoIndex", () => {
  it("adds the header and keeps the rest", async () => {
    const original = new Response("hello", { status: 404, headers: { "Content-Type": "text/plain" } });
    original.headers.append("Set-Cookie", "a=1");
    original.headers.append("Set-Cookie", "b=2");
    const response = withNoIndex(original);
    expect(response.status).toBe(404);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(await response.text()).toBe("hello");
  });
});
