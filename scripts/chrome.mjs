// Drives the Chrome on this computer as a phone, over its DevTools protocol: enough for
// scripts/mobile-checks.mjs, without a browser-testing package.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const PLACES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A map with nothing on it, so that checks need no network. */
const EMPTY_STYLE = { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#f3ead7" } }] };

/** What 12Go's script leaves on the page, as far as we look at it. Checks never ask 12Go. */
const TWELVE_GO_STAND_IN = `for (const s of document.querySelectorAll("script[data-one2go]:not(.complete)")) { s.className = "complete"; const d = document.createElement("div"); d.className = "one2go"; d.style = "width:250px;height:320px;border:1px solid #0b0"; s.after(d); }`;

/** A Chrome of its own, with a fresh profile that goes with it. */
export async function startChrome() {
  const binary = PLACES.find((p) => p && existsSync(p));
  if (!binary) throw new Error("Chrome isn't installed: set CHROME_PATH");
  const profile = await mkdtemp(path.join(tmpdir(), "sfp-chrome-"));
  const chrome = spawn(binary, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const address = await new Promise((resolve, reject) => {
    let log = "";
    chrome.on("exit", () => reject(new Error(`Chrome stopped: ${log.slice(-300)}`)));
    chrome.stderr.on("data", (chunk) => {
      log += chunk;
      const found = /DevTools listening on (ws:\S+)/.exec(log);
      if (found) resolve(found[1]);
    });
  });
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
  let next = 0;
  const waiting = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return listeners.forEach((listener) => listener(message));
    const { resolve, reject, method } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) reject(new Error(`${method}: ${message.error.message}`));
    else resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      waiting.set(id, { resolve, reject, method });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  /** A phone-sized page. With `realMap`, the map's pictures come from OpenFreeMap. `twelveGo`: "form" (a stand-in for 12Go's script), "fail" or "real". */
  async function openPhone({ width = 390, height = 844, realMap = false, touch = true, twelveGo = "form" } = {}) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const errors = [];
    /** Requests for the map, answered here or not. */
    const mapRequests = [];
    /** Requests for 12Go's form script. */
    const formRequests = [];
    listeners.add(({ method, params, sessionId: from }) => {
      if (from !== sessionId) return;
      if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method !== "Fetch.requestPaused") return;
      const { requestId, request } = params;
      if (request.url.includes("trainbusferry")) {
        formRequests.push(request.url);
        const reply = twelveGo === "real"
          ? call("Fetch.continueRequest", { requestId })
          : twelveGo === "fail"
            ? call("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" })
            : call("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/javascript" }], body: Buffer.from(TWELVE_GO_STAND_IN).toString("base64") });
        return reply.catch(() => {});
      }
      mapRequests.push(request.url);
      const answer = realMap
        ? call("Fetch.continueRequest", { requestId })
        : call("Fetch.fulfillRequest", {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: "*" }],
            body: Buffer.from(JSON.stringify(EMPTY_STYLE)).toString("base64"),
          });
      answer.catch(() => {});
    });
    await call("Page.enable");
    await call("Runtime.enable");
    await call("Network.enable");
    await call("Fetch.enable", { patterns: [{ urlPattern: "https://tiles.openfreemap.org/*" }, { urlPattern: "*://cdn0.trainbusferry.com/tools/form/*" }] });
    const setSize = (w, h) => call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: touch });
    await setSize(width, height);
    await call("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 5 });

    async function run(expression) {
      const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }
    async function until(expression, ms = 15_000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        // A page that is just changing has no answer yet.
        if (await run(expression).catch(() => false)) return;
        await wait(50);
      }
      throw new Error(`Waited ${ms / 1000} s for ${expression}`);
    }
    const touchAt = (type, points) => call("Input.dispatchTouchEvent", { type, touchPoints: points });
    return {
      call, run, until, errors, mapRequests, formRequests, setSize,
      async goto(url) {
        await call("Page.navigate", { url });
        await wait(100);
        await until("document.readyState === 'complete'");
      },
      async tap(x, y) {
        await touchAt("touchStart", [{ x, y }]);
        await touchAt("touchEnd", []);
      },
      /** A finger's drag, slow enough not to be a flick unless `ms` is short. */
      async drag(from, to, ms = 300) {
        const steps = 12;
        await touchAt("touchStart", [from]);
        for (let i = 1; i <= steps; i++) {
          await wait(ms / steps);
          await touchAt("touchMove", [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
        }
        await touchAt("touchEnd", []);
      },
      async screenshot(file) {
        const { data } = await call("Page.captureScreenshot", { format: "png" });
        await writeFile(file, Buffer.from(data, "base64"));
      },
    };
  }

  return {
    openPhone,
    async stop() {
      const gone = new Promise((resolve) => chrome.once("exit", resolve));
      socket.close();
      chrome.kill();
      await Promise.race([gone, wait(5_000)]);
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
