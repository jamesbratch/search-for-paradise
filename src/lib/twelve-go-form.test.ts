import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/embed/12go-form/route";
import {
  embedHtml,
  FORM_SCRIPT_URL,
  formAttributes,
  formEmbedSrc,
  formPlaceName,
  LEG_SUB_ID,
  parseFormParams,
  poweredByHref,
} from "./twelve-go-form";

const query = (params: Record<string, string>) => new URLSearchParams(params);
const leg = { from: "Kuta Lombok", to: "Gili Trawangan", sub_id: "sfp-leg" };

describe("12Go search form", () => {
  it("prefills plain place names: brackets, slashes and dashes removed", () => {
    expect(formPlaceName("Kuta (Lombok)")).toBe("Kuta Lombok");
    expect(formPlaceName("Long Beach (San Vicente)")).toBe("Long Beach San Vicente");
    expect(formPlaceName("Hua Hin / Cha-am")).toBe("Hua Hin");
    expect(formPlaceName("Phan Rang – Tháp Chàm Ninh Thuận")).toBe("Phan Rang - Tháp Chàm Ninh Thuận");
    expect(formPlaceName("Gili Trawangan")).toBe("Gili Trawangan");
  });

  it("writes the constructor's attributes, with both places and the leg sub_id", () => {
    const attributes = formAttributes({ from: "Kuta (Lombok)", to: "Gili Trawangan", subId: LEG_SUB_ID });
    expect(attributes).toMatchObject({
      "data-one2go": "17995494",
      "data-origin": "Kuta Lombok",
      "data-destination": "Gili Trawangan",
      "data-sub_id": "sfp-leg",
      "data-domain": "12go.asia",
      "data-language": "en",
      "data-adaptive": "1",
    });
    expect(FORM_SCRIPT_URL).toBe("https://cdn0.trainbusferry.com/tools/form/en/?id=17995494&domain=12go.asia");
  });

  it("carries the sub_id on the mandatory Powered by link", () => {
    expect(poweredByHref(LEG_SUB_ID)).toBe("https://12go.asia/?z=17995494&sub_id=sfp-leg");
  });

  it("points the frame at our embed page with plain names", () => {
    expect(formEmbedSrc({ from: "Kuta (Lombok)", to: "Gili Trawangan", subId: LEG_SUB_ID })).toBe(
      "/embed/12go-form?from=Kuta+Lombok&to=Gili+Trawangan&sub_id=sfp-leg",
    );
  });
});

describe("embed page parameters", () => {
  it("accepts letters, digits, spaces and hyphens, and our sub_id", () => {
    expect(parseFormParams(query(leg))).toEqual({ from: "Kuta Lombok", to: "Gili Trawangan", subId: "sfp-leg" });
    expect(parseFormParams(query({ ...leg, from: "Đà Nẵng", to: "Ko Pha-ngan 2" }))).not.toBeNull();
  });

  it.each([
    ["markup", { from: '"><script>alert(1)</script>' }],
    ["quotes", { to: 'Koh "Lipe"' }],
    ["brackets", { from: "Kuta (Lombok)" }],
    ["a slash", { to: "Hua Hin / Cha-am" }],
    ["an ampersand", { to: "A & B" }],
    ["empty", { from: "" }],
    ["only spaces", { from: "   " }],
    ["a leading space", { from: " Kuta" }],
    ["a newline", { to: "Gili\nAir" }],
    ["too long", { from: "a".repeat(61) }],
    ["an unknown sub_id", { sub_id: "someone-else" }],
    ["a sub_id with a space", { sub_id: "sfp leg" }],
    ["no sub_id", { sub_id: "" }],
  ])("refuses %s", (_, change) => {
    expect(parseFormParams(query({ ...leg, ...change }))).toBeNull();
  });

  it("refuses a missing parameter", () => {
    expect(parseFormParams(query({ from: "Kuta Lombok", sub_id: "sfp-leg" }))).toBeNull();
  });

  it("escapes what it writes into the page", () => {
    const html = embedHtml({ from: "Kuta Lombok", to: "Gili Trawangan", subId: "sfp-leg" });
    expect(html).toContain('data-origin="Kuta Lombok"');
    expect(html).toContain('data-destination="Gili Trawangan"');
    expect(html).toContain('data-sub_id="sfp-leg"');
    expect(html).toContain('data-adaptive="1"');
    expect(html).toContain(`src="${FORM_SCRIPT_URL.replace(/&/g, "&amp;")}"`);
    expect(html).toContain(
      '<div id="powered">Powered by <a href="https://12go.asia/?z=17995494&amp;sub_id=sfp-leg" target="_blank" rel="sponsored noopener noreferrer">12Go system</a></div>',
    );
    // The form's search opens 12Go in a new tab, out of the sandbox.
    expect(html).toContain('<base target="_blank">');
    // Keeps jQuery's show() on the script tag from needing a same-origin helper frame.
    expect(html).toContain("script[data-one2go]{display:block;height:0}");
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
  });
});

describe("GET /embed/12go-form", () => {
  const get = (params: Record<string, string>) =>
    GET(new Request(`http://localhost/embed/12go-form?${new URLSearchParams(params)}`));
  beforeEach(() => vi.stubEnv("TWELVE_GO_FORM", "on"));
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, "", "off"])("is a 404 with nothing of 12Go's unless turned on (%s)", async (setting) => {
    vi.stubEnv("TWELVE_GO_FORM", setting);
    const response = get(leg);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not found");
  });

  it("serves the form page, framable only by our own pages", async () => {
    const response = get(leg);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await response.text()).toContain('data-origin="Kuta Lombok"');
  });

  it("answers 400, with nothing of 12Go's, when a parameter is not allowed", async () => {
    const response = get({ ...leg, to: "<b>x</b>" });
    expect(response.status).toBe(400);
    const body = await response.text();
    expect(body).not.toContain("trainbusferry");
    expect(body).not.toContain("<b>");
    expect(get({ ...leg, sub_id: "sfp-other" }).status).toBe(400);
  });
});
