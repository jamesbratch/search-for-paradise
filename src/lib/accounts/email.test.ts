import { afterEach, describe, expect, it, vi } from "vitest";
import { sendSignInEmail } from "./email";

const URL_ = "https://searchforparadise.com/sign-in/confirm?token=abc&next=%2Ftrip%3Fstart%3D1";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the sign-in email", () => {
  it("goes to the one address, from ours, as text and as HTML", async () => {
    const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ id: "1" }));
    vi.stubGlobal("fetch", send);
    await sendSignInEmail("key", "ann@example.com", URL_, "123456");
    const [address, init] = send.mock.calls[0];
    expect(address).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ Authorization: "Bearer key" });
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      from: "Search for Paradise <signin@searchforparadise.com>",
      to: ["ann@example.com"],
      reply_to: "hello@searchforparadise.com",
      subject: "Your Search for Paradise sign-in link",
    });
    expect(body.text).toContain(URL_);
    const inHtml = URL_.replace("&", "&amp;");
    expect(body.html).toContain(`href="${inHtml}"`);
    // The code in large text, then the button, then the plain link.
    expect(body.html).toMatch(/font-size:36px[^>]*>123456</);
    const places = [">123456<", ">Sign in</a>", `>${inHtml}<`].map((part) => body.html.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual(places.toSorted((a, b) => a - b));
    expect(body.text.indexOf("123456")).toBeLessThan(body.text.indexOf(URL_));
    // Every sentence of the text is in the HTML too.
    for (const line of body.text.split("\n").filter(Boolean)) expect(body.html).toContain(line.replace("&", "&amp;"));
    expect(body.html).not.toMatch(/<img|<script|<link|<style|class=/);
    // The brand's colours only: a deep blue button with white text, links in the same blue, near-black and grey text.
    expect([...new Set(body.html.match(/#[0-9a-f]{3,6}\b/gi))].sort()).toEqual(["#0a0a0a", "#1a73b8", "#4a4a4a", "#ffffff"]);
    expect(body.html).toMatch(/<td bgcolor="#1a73b8"[^>]*><a [^>]*color:#ffffff[^>]*>Sign in<\/a>/);
    expect(body.html).toContain(`<a href="${inHtml}" style="color:#1a73b8;text-decoration:underline;word-break:break-all">${inHtml}</a>`);
  });

  it("throws when refused, logging neither the address nor the link", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ message: "ann@example.com" }, { status: 403 }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendSignInEmail("key", "ann@example.com", URL_, "123456")).rejects.toThrow("not sent");
    expect(log.mock.calls.flat().join()).toBe("[accounts] Resend refused a sign-in email: 403");
  });
});
