// The maps on a phone (390 × 844), in a real Chrome on the built site: npm run check:mobile.
// Offline, with an empty map; with `shots` (a folder) it saves screenshots on the real map.

import assert from "node:assert/strict";
import path from "node:path";
import { startChrome } from "./chrome.mjs";

/** Opens "Transport options" on every leg card. */
const openOptions = `document.querySelectorAll("[data-stop] details").forEach((d) => (d.open = true))`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Six stops, four of them round Cebu and Bohol: their pins used to hide each other. */
const CLOSE = ["area-coron", "area-cebu-city", "area-moalboal", "area-malapascua", "area-loboc", "area-panglao"];
const TRIPS = [
  CLOSE,
  ["area-ubud", "area-canggu", "area-gili-trawangan", "area-gili-air"],
  ["phuket", "koh-phi-phi", "koh-lanta", "krabi-ao-nang", "koh-lipe"],
  ["area-el-nido", "area-port-barton", "area-puerto-princesa"],
  ["agoda-9395", "area-ubud"],
  ["area-ubud"],
];

/** What is on the trip page's map, read in the page. */
const READ_MAP = `(() => {
  const box = (e) => { const r = e?.getBoundingClientRect(); return r?.width ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null; };
  const button = (text) => [...document.querySelectorAll(".route-map button")].find((b) => b.textContent.trim() === text);
  return {
    pins: [...document.querySelectorAll('.route-map button[aria-label^="Stop "]')].map((pin) => {
      const r = pin.firstElementChild.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      return { label: pin.getAttribute("aria-label"), x, y, r: r.width / 2, onTop: pin.contains(document.elementFromPoint(x, y)), name: getComputedStyle(pin.querySelector("[data-name]")).display !== "none" };
    }),
    panel: box(document.querySelector('[aria-label="Itinerary"]')),
    map: box(document.querySelector(".route-map")),
    label: box([...document.querySelectorAll(".route-map p")].find((p) => p.textContent.startsWith("Route order"))),
    credit: box(document.querySelector(".route-map .maplibregl-ctrl-attrib")),
    expand: box(button("Expand map")),
    close: box(button("Close")),
    handle: box(document.querySelector('[aria-label^="Resize map"]')),
  };
})()`;

const touches = (pin, box) =>
  box && Math.hypot(Math.max(box.left - pin.x, 0, pin.x - box.right), Math.max(box.top - pin.y, 0, pin.y - box.bottom)) < pin.r;

/** Every number in sight, apart from the others, and what a tap there would hit. */
function assertPins(map, count, covers) {
  assert.equal(map.pins.length, count);
  for (const pin of map.pins) {
    assert.ok(pin.onTop, `${pin.label} is covered`);
    assert.ok(pin.x - pin.r >= map.map.left && pin.x + pin.r <= map.map.right && pin.y - pin.r >= map.map.top && pin.y + pin.r <= map.map.bottom, `${pin.label} is off the map`);
    for (const cover of covers) assert.ok(!touches(pin, map[cover]), `${pin.label} is under the ${cover}`);
  }
  for (const [i, a] of map.pins.entries()) {
    for (const b of map.pins.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 40, `${a.label} and ${b.label} are too close`);
  }
}

/** Returns how many failed. */
export async function mobileChecks({ base, db, password, cookie, save, share, day, shots, lastCode, lastHtml, only = "" }) {
  const urlOf = (stops) => `start=${day(40)}&end=${day(40 + 3 * stops.length)}&stops=${stops.map((s) => `${s}:3`).join()}&adults=2&currency=USD`;
  const ids = [];
  for (const stops of TRIPS) ids.push(await save(urlOf(stops)));
  const token = await share(ids[0]);
  const TRIP = `/trip?${urlOf(CLOSE)}`;
  const chrome = await startChrome();

  async function open(size) {
    const page = await chrome.openPhone({ ...size, realMap: Boolean(shots) });
    const [name, value] = cookie.split(/=(.*)/s);
    await page.call("Network.setCookie", { name, value, url: String(base) });
    // Chrome then remembers the preview password.
    const first = Object.assign(new URL("/favicon.ico", base), { username: "anyone", password });
    await page.goto(first.href);
    const go = page.goto;
    page.goto = (url) => go(new URL(url, base).href);
    page.map = () => page.run(READ_MAP);
    page.shot = async (file) => {
      if (!shots) return;
      await wait(4_000);
      await page.screenshot(path.join(shots, `${file}.png`));
    };
    /** The panel has come to rest, and the map has been fitted above it. */
    page.panelAt = async (snap, what) => {
      const height = { full: "p.parentElement.offsetHeight - 120", half: "innerHeight / 2", collapsed: "57" }[snap];
      await page.until(`(() => { const p = document.querySelector('[aria-label="Itinerary"]'); return !p.getAnimations().length && Math.abs(p.offsetHeight - (${height})) < 3; })()`, 5_000).catch(() => assert.fail(`${what}: the panel isn't there`));
      await wait(400);
    };
    page.tapOn = async (box) => page.tap((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    return page;
  }

  /** The home page: each part's top, in the order they should come. */
  const READ_HOME = `(() => {
    const top = (e) => e.getBoundingClientRect().top + scrollY;
    const withText = (selector, text) => [...document.querySelectorAll(selector)].find((e) => e.textContent.trim().startsWith(text));
    const parts = [document.querySelector("main img"), withText("h1", "Where are you going?"), withText("label", "Where in Southeast Asia?"), withText("h2", "Your places"), withText("label", "Arrive"), withText("label", "Adults"), withText("h2", "Popular in") ?? withText("h2", "Near your places"), withText("button", "Build my route"), document.querySelector("footer")];
    return {
      tops: parts.map(top), maps: document.querySelectorAll(".route-map, canvas").length, wide: document.documentElement.scrollWidth,
      pills: [...document.querySelectorAll("ul[aria-labelledby=suggested-places] button")].map((b) => ({ text: b.textContent, colour: getComputedStyle(b).color, border: getComputedStyle(b).borderTopColor, ground: getComputedStyle(b).backgroundColor })),
      footer: withText("footer p", "Made by James of") !== undefined,
    };
  })()`;
  const DEEP_BLUE = "rgb(26, 115, 184)";

  const checks = [
    ["home: the whole form in its order, without a map, and a popular place added at a tap, on a phone and a desktop", async () => {
      for (const [width, height] of [[390, 844], [1440, 900]]) {
        const page = await open(width === 390 ? {} : { width, height, touch: false });
        await page.goto("/");
        await page.until(`document.querySelectorAll("ul[aria-labelledby=suggested-places] button").length === 8`);
        const home = await page.run(READ_HOME);
        assert.deepEqual(home.tops, home.tops.toSorted((a, b) => a - b));
        assert.deepEqual([home.maps, home.wide, home.footer], [0, width, true]);
        for (const pill of home.pills) assert.deepEqual([pill.colour, pill.border], [DEEP_BLUE, DEEP_BLUE], pill.text);
        await page.shot(`home-${width}`);
        await page.run(`document.querySelector("ul[aria-labelledby=suggested-places] button").click()`);
        await page.until(`document.body.textContent.includes("1 selected") && document.querySelector('button[aria-label="Remove Phuket"]') !== null`);
        await page.until(`[...document.querySelectorAll("form h2")].some((h) => h.textContent === "Near your places")`);
        const one = await page.run(READ_HOME);
        assert.deepEqual([one.tops, one.maps, one.wide], [one.tops.toSorted((a, b) => a - b), 0, width]);
        await page.run(`document.querySelector("ul[aria-labelledby=suggested-places] button").click()`);
        await page.until(`document.body.textContent.includes("2 selected")`);
        // The footer's Feedback opens the form.
        await page.run(`[...document.querySelectorAll("footer button")].find((b) => b.textContent === "Feedback").click()`);
        await page.until(`document.querySelector("footer dialog[open] textarea") !== null`);
        assert.deepEqual(page.errors, []);
      }
    }],
    ["forms: the main button pinned on phones and under the form on wider screens, and no Budget or Luxury", async () => {
      const read = `(() => {
        const form = document.querySelector("main form"); const bar = form.lastElementChild; const button = bar.querySelector("button[type=submit]").getBoundingClientRect();
        return { position: getComputedStyle(bar).position, gap: button.top - bar.previousElementSibling.getBoundingClientRect().bottom, bottom: innerHeight - bar.getBoundingClientRect().bottom, scrolls: document.documentElement.scrollHeight > innerHeight,
          interests: [...document.querySelectorAll("button[aria-pressed]")].map((b) => b.textContent) };
      })()`;
      for (const [width, height] of [[390, 664], [768, 1024], [1440, 900]]) {
        const page = await open(width === 390 ? {} : { width, height, touch: false });
        if (width === 390) await page.setSize(width, height);
        for (const path of ["/", "/suggest?country=PH&interests=budget,food"]) {
          await page.goto(path);
          await page.until(`document.querySelector("main form button[type=submit]") !== null`);
          await wait(300);
          const form = await page.run(read);
          if (width === 390) {
            // In sight before any scrolling: at the screen's edge where the form is longer than the screen.
            assert.ok(form.position === "sticky" && form.bottom >= 0 && form.scrolls, `${path} ${JSON.stringify(form)}`);
            if (path !== "/") assert.equal(Math.round(form.bottom), 0);
          }
          else assert.ok(form.position === "static" && form.gap > 0 && form.gap <= 40, `${path} at ${width}: ${JSON.stringify(form)}`);
          if (path !== "/") assert.deepEqual(form.interests, ["Beaches", "Diving & snorkelling", "Island hopping", "Nightlife", "Food", "Culture & temples", "Nature & hiking", "Surf", "Relaxing"]);
        }
        assert.deepEqual(page.errors, []);
      }
    }],
    ["every page: nothing to scroll sideways, date boxes inside their columns and no place or hotel filter cut off, at 375 and 390 px", async () => {
      for (const width of [375, 390]) {
        const page = await open({ width });
        const paths = ["/", `/?${urlOf(CLOSE)}`, "/suggest?country=PH", "/suggest?country=TH&interests=beaches", TRIP, `/trip/hotels?${urlOf(CLOSE)}&stop=1`, "/trips", `/shared/${token}`, "/privacy", "/no-such-page"];
        const look = async (path) => {
          await page.goto(path);
          await page.until(`document.querySelector("main, h1") !== null`);
          await wait(400);
          const seen = await page.run(`(() => {
            const box = (e) => e.getBoundingClientRect();
            return {
              // Not against innerWidth, which grows with a page that is too wide.
              wide: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
              dates: [...document.querySelectorAll("input[type=date]")].map((e) => ({ plain: getComputedStyle(e).appearance === "none", inside: box(e).right <= box(e.closest("label")).right + 0.5 })),
              filters: document.querySelectorAll("[aria-label='Sort and filter hotels'] :is(button, select)").length,
              cut: [...document.querySelectorAll("ul[aria-labelledby=suggested-places] button, [aria-label='Sort and filter hotels'] :is(button, select)")].filter((b) => box(b).left < 16 || box(b).right > ${width} - 16).map((b) => b.textContent),
            };
          })()`);
          assert.ok(seen.wide <= width, `${path} is ${seen.wide} px wide on a ${width} px phone`);
          // Chrome never has iOS Safari's too-wide date box: "plain" is what prevents it there.
          assert.ok(seen.dates.every((d) => d.plain && d.inside), `${path} at ${width}: ${JSON.stringify(seen.dates)}`);
          assert.equal(seen.dates.length, /^\/(\?|$|suggest)/.test(path) ? 2 : 0, path);
          assert.equal(seen.filters, path.startsWith("/trip/hotels") ? 7 : 0, path);
          assert.deepEqual(seen.cut, [], `${path} at ${width}`);
        };
        for (const path of paths) await look(path);
        await page.call("Network.clearBrowserCookies");
        for (const path of ["/sign-in", "/sign-in/confirm?token=x"]) await look(path);
        assert.deepEqual(page.errors, []);
      }
    }],
    ["footer: every row centred, within the page content's width, at 1440 and 1920 px", async () => {
      for (const width of [1440, 1920]) {
        const page = await open({ width, height: 1000, touch: false });
        for (const path of ["/", "/suggest?country=PH", "/privacy", "/no-such-page"]) {
          await page.goto(path);
          await page.until(`document.querySelector("footer") !== null`);
          const { main, rows } = await page.run(`(() => {
            const box = (e) => e.getBoundingClientRect();
            const rows = new Map();
            for (const e of document.querySelectorAll("footer p, footer li, footer div > a")) { const r = box(e); const key = Math.round((r.top + r.bottom) / 2); const row = rows.get(key) ?? { left: Infinity, right: 0 }; rows.set(key, { left: Math.min(row.left, r.left), right: Math.max(row.right, r.right) }); }
            const m = box(document.querySelector("main")); return { main: { left: m.left, right: m.right }, rows: [...rows.values()] };
          })()`);
          assert.ok(rows.length >= 2);
          for (const row of rows) assert.ok(row.left >= main.left && row.right <= main.right && Math.abs(row.left + row.right - main.left - main.right) < 4, `${path} at ${width}: ${JSON.stringify({ main, row })}`);
        }
      }
    }],
    ["every map on phones: nothing of the panel's on it, and every part of the panel solid, at 375 and 390 px", async () => {
      // iOS Safari draws a live map over what lies on it, so the two must never share any room.
      const read = (panel, map) => `(() => {
        const box = (e) => e.getBoundingClientRect();
        const map = box(document.querySelector('${map}'));
        const on = (r) => r.width > 1 && r.height > 1 && r.left < map.right - 0.5 && r.right > map.left + 0.5 && r.top < map.bottom - 0.5 && r.bottom > map.top + 0.5;
        const parts = [...document.querySelectorAll('${panel}')];
        const text = [];
        for (const part of parts) {
          const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) {
            if (!walk.currentNode.data.trim()) continue;
            const range = document.createRange(); range.selectNodeContents(walk.currentNode);
            // Rows further down the list are cut off by it.
            if ([...range.getClientRects()].some((r) => on(r) && r.bottom > box(part).top)) text.push(walk.currentNode.data);
          }
        }
        return { map: map.height, parts: parts.length, on: parts.filter((e) => on(box(e))).length, text,
          clear: parts.filter((e) => box(e).height && !/^rgb\\(/.test(getComputedStyle(e).backgroundColor)).map((e) => e.tagName) };
      })()`;
      const PANEL = '[aria-label="Itinerary"], [aria-label="Itinerary"] > header, [aria-label="Itinerary"] > div, [aria-label="Itinerary"] > footer';
      for (const width of [375, 390]) {
        const page = await open({ width });
        const assertApart = async (what, panel, map, solid = true) => {
          const seen = await page.run(read(panel, map));
          assert.ok(seen.map >= 100 && seen.parts >= 2, `${what} at ${width}: ${JSON.stringify(seen)}`);
          assert.deepEqual([seen.on, seen.text], [0, []], `${what} at ${width}: on the map`);
          if (solid) assert.deepEqual(seen.clear, [], `${what} at ${width}: no background`);
        };
        const ready = `document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 6`;
        await page.goto(TRIP);
        await page.until(ready);
        await assertApart("trip", PANEL, ".route-map");
        // As most come to it, which is when it went wrong.
        await page.goto(`/?${urlOf(CLOSE)}`);
        await page.until(`document.querySelector("main form button[type=submit]:enabled") !== null`);
        await wait(300);
        await page.run(`document.querySelector("main form button[type=submit]").click()`);
        await page.until(`location.pathname === "/trip" && ${ready}`);
        await assertApart("trip after Build my route", PANEL, ".route-map");
        // Safari's toolbar going away, and a shorter screen.
        for (const height of [940, 664, 844]) {
          await page.setSize(width, height);
          await wait(400);
          await assertApart(`trip, ${height} px high`, PANEL, ".route-map");
          assertPins(await page.map(), 6, ["panel", "label", "expand", "credit"]);
        }
        await page.goto(`/trip/hotels?${urlOf(["area-ubud"])}&stop=1`);
        await page.until(`document.querySelector("[data-hotel-id]") !== null`);
        await assertApart("hotels", "main > header, main > div:not(.isolate), [data-price-note]", "main > .isolate", false);
        assert.deepEqual(page.errors, []);
      }
    }],
    ["trip panel: one line of heading and one row of buttons, solid, with an edge, at 375 and 390 px", async () => {
      const look = `(() => {
        const panel = document.querySelector('[aria-label="Itinerary"]'); const [header, list, bar] = ["header", "div", "footer"].map((t) => panel.querySelector(":scope > " + t));
        const s = getComputedStyle(header); const box = (e) => e.getBoundingClientRect();
        const inBar = [...bar.querySelectorAll("a, button")].map((e) => ({ text: e.innerText.replace(/\\s+/g, " ").trim(), height: box(e).height, width: box(e).width, top: box(e).top, left: box(e).left, right: box(e).right, cut: e.scrollWidth > e.clientWidth + 1 }));
        const h1 = [...header.querySelectorAll("h1")].find((e) => e.checkVisibility());
        return { ground: s.backgroundColor, line: s.borderBottomWidth, shadow: s.boxShadow !== "none", z: s.zIndex, apart: Math.round(box(list).top - box(header).bottom), first: box(list.firstElementChild).top - box(header).bottom, heading: [...h1.children].filter((e) => !e.matches(".sr-only") && box(e).top < box(h1).bottom).map((e) => e.textContent.replace(/\u00a0/g, " ")).join(""), cut: h1.scrollWidth > h1.clientWidth, status: [...header.querySelectorAll("[role=status]")].find((e) => e.checkVisibility()).textContent, header: box(header).bottom - box(panel).top, bar: box(bar).height, inBar };
      })()`;
      const oneRow = (seen, width, what) => {
        assert.ok(seen.header <= 60 && !seen.cut, `${what}: the heading is ${seen.header} px, ${seen.heading}`);
        assert.ok(seen.bar <= 62 && new Set(seen.inBar.map((b) => b.top)).size === 1, `${what}: the bar is ${seen.bar} px: ${JSON.stringify(seen.inBar)}`);
        for (const b of seen.inBar) assert.ok(b.height >= 44 && b.width >= 44 && !b.cut && b.left >= 16 && b.right <= width - 16, `${what}: ${JSON.stringify(b)}`);
        assert.ok(seen.inBar[0].width > 1.2 * Math.max(...seen.inBar.slice(1).map((b) => b.width)), `${what}: the main button isn't the largest`);
      };
      for (const width of [375, 390]) {
        const page = await open({ width });
        // The longest dates and a chip, then a trip that is right, then one of the person's own.
        for (const [query, heading, status, buttons] of [
          ["start=2027-09-28&end=2027-10-24&stops=area-coron:7,area-moalboal:7&adults=2&currency=USD", "28 Sept – 24 Oct", "12 nights short", ["See hotels for each stop", "Save trip"]],
          ["start=2027-09-28&end=2027-10-08&stops=area-coron:14,area-moalboal:8&adults=2&currency=USD", "28 Sept – 8 Oct", "12 nights too many", ["See hotels for each stop", "Save trip"]],
          ["start=2027-01-02&end=2027-01-30&stops=area-coron:14,area-cebu-city:7,area-moalboal:7&adults=2&currency=USD", "2–30 Jan · 28 nights", "", ["See hotels for each stop", "Save trip"]],
          [`${urlOf(CLOSE).replace("adults=2", "adults=3")}&saved=${ids[0]}`, null, "", ["See hotels for each stop", "Save", "Save new"]],
        ]) {
          await page.goto(`/trip?${query}`);
          await page.until(`document.querySelector("[data-stop]")?.checkVisibility() === true`);
          const seen = await page.run(look);
          assert.deepEqual([seen.ground, seen.line, seen.shadow, seen.z, seen.apart], ["rgb(255, 255, 255)", "1px", true, "10", 0]);
          assert.ok(seen.first >= 12, `the list starts ${seen.first} px below the heading`);
          if (heading) assert.equal(seen.heading, heading);
          assert.equal(seen.status, status);
          assert.deepEqual(seen.inBar.map((b) => b.text), buttons);
          oneRow(seen, width, `${buttons.at(-1)} at ${width}`);
          if (!status) continue;
          // A tap at the warning's left end, near the handle, explains it, and another puts that away.
          const warning = `[...document.querySelectorAll('[aria-label="Itinerary"] header [role=status] button')].find((e) => e.checkVisibility())`;
          for (const shown of [true, false]) {
            const at = await page.run(`${warning}.getBoundingClientRect().toJSON()`);
            await page.tap(at.left + 6, at.top + at.height / 2);
            await page.until(`document.querySelector('[aria-label="Itinerary"] > header').textContent.includes("Your dates have") === ${shown}`, 3_000);
            if (shown) await page.shot(`trip-warning-${width}`);
          }
          await page.panelAt("half", "after the warning");
        }
        await page.run(`[...document.querySelectorAll("button")].find((b) => b.textContent === "Save changes").click()`);
        await page.until(`document.querySelector('[aria-label="Itinerary"] > footer').textContent.includes("Saved.")`);
        const seen = await page.run(look);
        assert.deepEqual(seen.inBar.map((b) => b.text), ["See hotels for each stop", "My trips"]);
        oneRow(seen, width, `saved at ${width}`);
        // As it was, for the next width.
        await page.run(`fetch("/api/trips/${ids[0]}", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trip: ${JSON.stringify(urlOf(CLOSE))} }) }).then((r) => { if (!r.ok) throw new Error(r.status); })`);
        assert.deepEqual(page.errors, []);
      }
    }],
    ["trip panel: the heading and the top of the list drag it, a list scrolled down only scrolls, at 375 and 390 px", async () => {
      const list = `document.querySelector('[aria-label="Itinerary"] > div')`;
      const button = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Show full list")`;
      for (const width of [375, 390]) {
        const page = await open({ width });
        await page.goto(TRIP);
        await page.until(`document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 6`);
        await page.panelAt("half", "at first");
        const scrolled = () => page.run(`${list}.scrollTop`);
        const inList = async () => { const { top, height } = await page.run(`${list}.getBoundingClientRect().toJSON()`); return { x: 120, top, height }; };
        /** From the middle of the list, `by` px down. */
        const dragList = async (by, ms) => { const { x, top, height } = await inList(); const y = top + height / 2; await page.drag({ x, y }, { x, y: y + by }, ms); };

        // The button, which is there at half only.
        await page.tapOn(await page.run(`${button}.getBoundingClientRect().toJSON()`));
        await page.panelAt("full", "Show full list");
        assert.equal(await page.run(`${button} === undefined`), true);
        await page.shot(`trip-full-${width}`);
        // At full the list scrolls, both ways, and the panel stays.
        await dragList(-200, 500);
        await wait(600);
        const down = await scrolled();
        assert.ok(down > 100, `scrolled to ${down}`);
        await page.panelAt("full", "scrolling down the list");
        await dragList(60, 500);
        await wait(600);
        assert.ok((await scrolled()) < down);
        await page.panelAt("full", "scrolling up the list");
        // It stays where the finger left it.
        await page.run(`${list}.scrollTop = 133`);
        await wait(900);
        assert.equal(await scrolled(), 133);
        // From its top, down: the panel comes down with the finger.
        await page.run(`${list}.scrollTop = 0`);
        await wait(200);
        await dragList(200, 500);
        await page.panelAt("half", "pulled down by the list");
        // And up again.
        await dragList(-180, 400);
        await page.panelAt("full", "pulled up by the list");
        assert.equal(await scrolled(), 0);
        // By the heading, away from the handle, as far down as it goes; on "Edit" without opening it.
        const edit = await page.run(`document.querySelector('[aria-label="Itinerary"] > header a[href^="/?"]').getBoundingClientRect().toJSON()`);
        await page.drag({ x: edit.left + 20, y: edit.top + 22 }, { x: edit.left + 20, y: 820 });
        await page.panelAt("collapsed", "dragged down by the heading");
        assert.equal(await page.run("location.pathname"), "/trip");
        // A flick, short but quick, goes one further.
        const { handle } = await page.map();
        await page.drag({ x: width / 2, y: handle.top + 14 }, { x: width / 2, y: handle.top - 130 }, 120);
        await page.until(`document.querySelector('[aria-label="Itinerary"]').offsetHeight > 400 && !document.querySelector('[aria-label="Itinerary"]').getAnimations().length`);
        // The keyboard has all three.
        await page.run(`document.querySelector('[aria-label^="Resize map"]').focus()`);
        const press = (key) => page.run(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", bubbles: true, cancelable: true }))`);
        for (let i = 0; i < 2; i++) { await press("ArrowDown"); await wait(450); }
        await page.panelAt("collapsed", "two arrows down");
        await press("ArrowUp");
        await wait(100);
        assert.equal(await page.run(`document.querySelector('[aria-label="Itinerary"]').getAnimations().length`), 1, "it glides");
        await page.panelAt("half", "one arrow up");
        await page.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
        await press("ArrowUp");
        await wait(60);
        assert.equal(await page.run(`document.querySelector('[aria-label="Itinerary"]').getAnimations().length`), 0, "with reduced motion it doesn't");
        await page.panelAt("full", "with reduced motion");
        assert.deepEqual(page.errors, []);
      }
    }],
    ["search results: names and descriptions large, dark and whole, on a solid ground, at 375 and 390 px", async () => {
      for (const width of [375, 390]) {
        const page = await open({ width });
        await page.goto("/");
        await page.until(`Object.keys(document.querySelector("[role=combobox]") ?? {}).some((k) => k.startsWith("__reactProps"))`);
        for (const query of ["cebu", "islands", "bali", "philippines", "mactan", "phong nha", "somewhere quiet with beaches and good food"]) {
          await page.run(`document.querySelector("[role=combobox]").select()`);
          await page.call("Input.insertText", { text: query });
          await page.until(`document.querySelector("[role=combobox]").value === ${JSON.stringify(query)} && document.querySelectorAll("[role=option]").length > 0`);
          await wait(400);
          const seen = await page.run(`(() => {
            const list = document.querySelector("[role=listbox]"); const ground = getComputedStyle(list).backgroundColor; const edge = list.getBoundingClientRect();
            const small = [], pale = [], cut = [], tight = [];
            for (const row of list.children) {
              const box = row.getBoundingClientRect(); const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
              if (parseFloat(getComputedStyle(row).paddingTop) < 8) tight.push(row.textContent);
              while (walk.nextNode()) {
                const e = walk.currentNode.parentElement; const s = getComputedStyle(e); const text = walk.currentNode.data;
                // The arrow is a sign, not words.
                if (!text.trim() || text === "›") continue;
                const range = document.createRange(); range.selectNodeContents(walk.currentNode);
                if (parseFloat(s.fontSize) < 14) small.push(text);
                if (parseFloat(s.lineHeight) < 1.3 * parseFloat(s.fontSize)) tight.push(text);
                const [r, g, b] = s.color.match(/[\\d.]+/g).map(Number);
                // #4A4A4A or darker, by brightness: the advice line is dark red, the coverage label deep blue.
                const own = e.closest(".rounded-full");
                if (!own && 0.2126 * r + 0.7152 * g + 0.0722 * b > 74) pale.push(text + " " + s.color);
                if (s.textOverflow === "ellipsis" || s.wordBreak === "break-all" || [...range.getClientRects()].some((t) => t.right > box.right - 8 || t.left < box.left + 8 || t.bottom > box.bottom || t.top < box.top)) cut.push(text);
              }
            }
            return { ground, inside: edge.left >= 0 && edge.right <= ${width}, small, pale, cut, tight };
          })()`);
          assert.deepEqual(seen, { ground: "rgb(255, 255, 255)", inside: true, small: [], pale: [], cut: [], tight: [] }, `"${query}" at ${width}`);
          if (query === "cebu" || query === "islands") await page.shot(`search-${query}-${width}`);
        }
        // The results stay under the pinned button.
        const over = await page.run(`(() => { const b = document.querySelector("main form button[type=submit]").getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.textContent; })()`);
        assert.equal(over, "Build my route");
        assert.deepEqual(page.errors, []);
      }
    }],
    ["trip map: every pin clear of the others, the panel, the label and the header, at all three sizes", async () => {
      const page = await open();
      await page.goto(TRIP);
      await page.until(`document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 6`);
      const over = ["panel", "label", "expand", "credit"];
      await page.panelAt("half", "at first");
      assertPins(await page.map(), 6, over);
      await page.shot("after-trip-half");

      const handle = async () => (await page.map()).handle;
      const dragTo = async (y, ms) => {
        const { left, right, top } = await handle();
        const x = (left + right) / 2;
        await page.drag({ x, y: top + 14 }, { x, y }, ms);
      };
      // Not quite there: it settles at the nearest.
      await dragTo(260);
      await page.panelAt("full", "dragged up");
      const strip = await page.map();
      assertPins(strip, 6, over);
      // The credit's line, whether or not the map's data has come.
      for (const pin of strip.pins) assert.ok(pin.y + pin.r <= strip.map.bottom - 24, `${pin.label} is on the credit`);
      await page.shot("after-trip-full");
      await dragTo(800);
      await page.panelAt("collapsed", "dragged down");
      assertPins(await page.map(), 6, over);
      assert.ok((await page.map()).pins.some((p) => p.name), "names show on the large map");
      await page.shot("after-trip-collapsed");
      // Then taps go between half and full.
      await page.tapOn({ ...(await handle()), bottom: (await handle()).top + 24 });
      await page.panelAt("half", "tapped when collapsed");
      await page.tapOn({ ...(await handle()), bottom: (await handle()).top + 24 });
      await page.panelAt("full", "tapped at half");
      assert.deepEqual(page.errors, []);
    }],
    ["trip map: a tap on each pin shows its name", async () => {
      const page = await open();
      await page.goto(TRIP);
      await page.until(`document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 6`);
      await page.panelAt("half", "at first");
      for (let i = 0; i < 6; i++) {
        const pin = (await page.map()).pins[i];
        await page.tap(pin.x, pin.y);
        await page.until(`getComputedStyle(document.querySelector('.route-map button[aria-label="${pin.label}"] [data-name]')).display !== "none"`, 3_000);
      }
    }],
    ["full-screen map: fills the screen, and the phone's back gesture or Close closes it", async () => {
      const page = await open();
      await page.goto("/privacy");
      await page.goto(TRIP);
      await page.until(`document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 6`);
      await page.panelAt("half", "at first");
      const address = await page.run("location.href");
      const isOpen = `document.querySelector('[role="dialog"][aria-label="Route map"]') !== null`;
      for (const closeIt of [
        async () => page.run("history.back()"),
        async () => page.tapOn((await page.map()).close),
      ]) {
        await page.tapOn((await page.map()).expand);
        await page.until(isOpen, 3_000);
        await wait(400);
        const map = await page.map();
        assert.deepEqual(map.map, { left: 0, top: 0, right: 390, bottom: 844 });
        assertPins(map, 6, ["label", "close", "credit"]);
        assert.equal(await page.run(`document.activeElement.textContent.trim()`), "Close");
        assert.equal(await page.run(`document.querySelectorAll(".maplibregl-map").length`), 1);
        await page.shot("after-full-screen");
        await closeIt();
        await page.until(`!(${isOpen})`, 3_000);
        await wait(400);
        assert.equal(await page.run("location.href"), address);
        assertPins(await page.map(), 6, ["panel", "label", "expand", "credit"]);
      }
      assert.deepEqual(page.errors, []);
    }],
    ["My trips: each card's map comes as it scrolls into view, one live map at most, and opens the trip", async () => {
      const page = await open();
      await page.goto("/trips");
      const pictures = `document.querySelectorAll('a[href^="/trip?"] img').length`;
      await page.until(`${pictures} >= 1`);
      await wait(1_000);
      const early = await page.run(pictures);
      assert.ok(early < TRIPS.length, `${early} of ${TRIPS.length} loaded before scrolling`);
      await page.shot("after-my-trips");
      await page.run(`window.mostMaps = 0; setInterval(() => (window.mostMaps = Math.max(window.mostMaps, document.querySelectorAll(".maplibregl-map").length)), 10)`);
      const cards = await page.run(`[...document.querySelectorAll('a[href^="/trip?"] svg')].map((svg) => {
        svg.scrollIntoView({ block: "center" });
        const dots = [...svg.querySelectorAll("circle")].map((c) => ({ x: +c.getAttribute("cx"), y: +c.getAttribute("cy"), r: +c.getAttribute("r") }));
        return { dots, numbers: [...svg.querySelectorAll("text")].map((t) => t.textContent.trim()).join() };
      })`);
      assert.deepEqual(cards.map((c) => c.numbers).sort(), TRIPS.map((stops) => stops.map((_, i) => i + 1).join()).sort());
      for (const { dots } of cards) {
        for (const [i, a] of dots.entries()) for (const b of dots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * a.r);
      }
      for (let i = 0; i < TRIPS.length; i++) {
        await page.run(`document.querySelectorAll('a[href^="/trip?"] svg')[${i}].scrollIntoView({ block: "center" })`);
        await page.until(`document.querySelectorAll('a[href^="/trip?"]:has(svg)')[${i}].querySelector("img") !== null`);
      }
      assert.ok((await page.run("window.mostMaps")) <= 1);
      await page.until(`document.querySelectorAll(".maplibregl-map").length === 0`, 6_000);
      const picture = await page.run(`(() => { const r = document.querySelector('a[href^="/trip?"]:has(svg)'); r.scrollIntoView({ block: "center" }); const b = r.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; })()`);
      await page.tapOn(picture);
      await page.until(`location.pathname === "/trip"`);
      assert.deepEqual(page.errors, []);
    }],
    ["trip panel: the buttons at the bottom never cover the route, however short the phone", async () => {
      const page = await open();
      const shown = `[...document.querySelectorAll('[aria-label="Itinerary"] > div a, [aria-label="Itinerary"] > div button, [aria-label="Itinerary"] > div iframe')].filter((e) => e.getBoundingClientRect().height)`;
      /** Each link and button, brought into view as a finger or the keyboard would: what covers its middle or its last line? */
      const covered = `${shown}.flatMap((e) => ["nearest", "end"].flatMap((block) => {
        const panel = e.closest('[aria-label="Itinerary"]');
        e.scrollIntoView({ block });
        const r = e.getBoundingClientRect();
        const bar = panel.querySelector(":scope > footer").getBoundingClientRect();
        // Taller than the list itself: only its end has to be reached.
        const tall = r.height > bar.top - panel.querySelector(":scope > header").getBoundingClientRect().bottom;
        if (tall && block === "nearest") return [];
        const at = tall ? [r.bottom - 3] : [r.top + r.height / 2, r.bottom - 3];
        const under = at.some((y) => { const top = document.elementFromPoint(r.left + r.width / 2, y); return !e.contains(top); });
        return under || r.bottom > bar.top + 1 ? [(e.getAttribute("aria-label") ?? e.textContent ?? "").slice(0, 60) + " " + block + " " + Math.round(r.top) + "-" + Math.round(r.bottom) + " bar " + Math.round(bar.top)] : [];
      }))`;
      for (const [height, stops] of [[844, CLOSE], [664, CLOSE], [568, TRIPS[2]]]) {
        await page.setSize(390, height);
        await page.goto(`/trip?${urlOf(stops)}`);
        await page.until(`document.querySelectorAll("[data-stop]").length === ${stops.length}`);
        await page.run(openOptions);
        // Each leg asks for its flight prices or road once it is in sight.
        await page.run(`(async () => { for (const stop of document.querySelectorAll("[data-stop]")) { stop.scrollIntoView(); await new Promise((r) => setTimeout(r, 150)); } })()`);
        await page.until(`${shown}.some((e) => /on 12Go/.test(e.textContent))`);
        assert.deepEqual(await page.run(covered), [], `${height} px high`);
        // Nothing of 12Go's before a tap.
        assert.ok(await page.run(`document.querySelector("iframe, script[data-one2go], a[href*='12go']") === null`));
        assert.deepEqual(page.formRequests, []);
        await page.shot(`trip-bottom-bar-${height}`);
        // The very end of the list clears the bar too.
        const end = await page.run(`(() => { const list = document.querySelector('[aria-label="Itinerary"] > div'); list.scrollTop = list.scrollHeight; return [list.lastElementChild.getBoundingClientRect().bottom, list.parentElement.querySelector(":scope > footer").getBoundingClientRect().top]; })()`);
        assert.ok(end[0] <= end[1], `${height} px high: the end of the list is under the bar`);
      }
      assert.deepEqual(page.errors, []);
    }],
    ["trip panel: 12Go's form opens on its leg at a tap, one at a time, and a plain link stands in when it can't load", async () => {
      const buttons = `[...document.querySelectorAll('button')].filter((b) => /on 12Go/.test(b.textContent))`;
      const press = async (page, n) => {
        await page.run(openOptions);
        await page.run(`${buttons}[${n}].scrollIntoView({ block: "center" })`);
        await wait(300);
        await page.tapOn(await page.run(`${buttons}[${n}].getBoundingClientRect().toJSON()`));
      };
      const page = await open();
      await page.goto(TRIP);
      await page.until(`${buttons}.length === ${CLOSE.length - 1}`);
      assert.equal(await page.run(`${buttons}.some((b) => b.checkVisibility({ contentVisibilityAuto: true }))`), false, "12Go is behind Transport options");
      await press(page, 0);
      await page.until(`document.querySelectorAll(".one2go").length === 1`);
      assert.match(await page.run(`document.querySelector("[data-uncounted]").parentElement.firstElementChild.textContent`), /^Travelling \w{3} \d+ \w{3} \d{4} from .+ to .+\. Enter these places and set this date in the form below\.$/);
      assert.equal(await page.run(`document.querySelector("#powered a").getAttribute("href")`), "https://12go.asia/?z=17995494&sub_id=sfp-form");
      assert.ok(await page.run(`document.documentElement.scrollWidth <= innerWidth && document.querySelector(".one2go").getBoundingClientRect().right <= innerWidth`));
      await page.shot("trip-12go-form");
      await press(page, 0); // the second leg's, now the first button
      await page.until(`document.querySelectorAll(".one2go").length === 1 && ${buttons}.length === ${CLOSE.length - 2}`);
      assert.equal(page.formRequests.length >= 1, true);
      assert.deepEqual(page.errors, []);

      const blocked = await open({ twelveGo: "fail" });
      await blocked.goto(TRIP);
      await blocked.until(`${buttons}.length > 0`);
      await press(blocked, 0);
      await blocked.until(`document.querySelector('a[data-link-source="12go"]')?.href === "https://12go.asia/?z=17995494&sub_id=sfp-deeplink"`);
      assert.equal(await blocked.run(`document.querySelector("[data-uncounted]")`), null);
    }],
    ["hotels: totals, sorting and nothing cut off; a click to Agoda is counted and its link unchanged", async () => {
      const page = await open();
      await page.goto(`/trip/hotels?${urlOf(["area-ubud"])}&stop=1`);
      await page.until(`document.body.textContent.includes("about US$150")`);
      const read = `(() => {
        const list = document.querySelector("[data-hotel-id]").parentElement;
        const bar = document.querySelector("[data-price-note]").getBoundingClientRect();
        return { bottom: Math.max(...[...document.querySelectorAll("[data-hotel-id]")].map((c) => c.getBoundingClientRect().bottom)), bar: bar.top, list: list.parentElement.getBoundingClientRect().height, wide: document.documentElement.scrollWidth, map: document.querySelector("main > .isolate").getBoundingClientRect().height };
      })()`;
      const before = await page.run(read);
      assert.ok(before.bottom <= before.bar && before.wide <= 390, JSON.stringify(before));
      assert.ok(before.map >= 200, `the map is only ${before.map} px high`);
      assert.equal(before.list, 208, "the cards take the room kept for them");
      await page.shot("hotels");
      // On a small iPhone the page scrolls, so that the map keeps its height and covers nothing.
      await page.setSize(375, 548);
      await wait(400);
      const small = await page.run(read);
      assert.ok(small.map >= 176 && small.bottom <= small.bar && small.list === 208 && small.wide <= 375, JSON.stringify(small));
      await page.shot("hotels-small-phone");
      await page.setSize(390, 844);
      await page.run(`(() => { const s = document.querySelector("select"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "value"); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
      await page.until(`document.body.textContent.includes("Half price, half review score")`);
      await page.shot("hotels-best-value");
      const href = await page.run(`(() => { const a = document.querySelector("[data-hotel-id] a"); const before = a.href; a.addEventListener("click", (e) => e.preventDefault()); a.click(); return [before, a.href]; })()`);
      assert.equal(href[0], href[1]);
      assert.match(href[0], /^https:\/\/www\.agoda\.com\/partners\/partnersearch\.aspx\?cid=99&/);
      const end = Date.now() + 5_000;
      let clicks = null;
      while (!clicks && Date.now() < end) {
        clicks = await db.prepare("SELECT count FROM daily_counts WHERE event = 'click-agoda'").first("count");
        await wait(100);
      }
      assert.equal(clicks, 1);
      assert.deepEqual(page.errors, []);
    }],
    ["shared trip: the same preview", async () => {
      const page = await open();
      await page.goto(`/shared/${token}`);
      await page.until(`document.querySelector('a[href^="/trip?"] img') !== null`);
      assert.equal(await page.run(`document.querySelectorAll('a[href^="/trip?"] svg text').length`), 6);
      await page.shot("after-shared");
    }],
    ["desktop: the panel beside the map as before, with no handle or Expand button", async () => {
      const page = await open({ width: 1280, height: 800, touch: false });
      await page.goto(TRIP);
      await page.until(`document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 6`);
      await wait(400);
      const map = await page.map();
      assert.deepEqual([map.panel, map.map], [{ left: 0, top: 0, right: 400, bottom: 800 }, { left: 400, top: 0, right: 1280, bottom: 800 }]);
      assert.deepEqual([map.handle, map.expand], [null, null]);
      assertPins(map, 6, []);
      await page.shot("after-desktop");
    }],
    ["desktop: the map offers places near the trip's own stops, and a stop taken out leaves its nights to assign", async () => {
      const page = await open({ width: 1280, height: 800, touch: false });
      const stops = ["area-ubud", "area-sanur", "area-kuta-lombok", "area-gili-trawangan"];
      await page.goto(`/trip?${urlOf(stops)}`);
      const offered = `[...document.querySelectorAll('.route-map button[aria-label^="Add "]')].filter((b) => getComputedStyle(b).display !== "none")`;
      await page.until(`${offered}.length > 0`);
      await wait(400);
      const pins = await page.run(`[...document.querySelectorAll('.route-map button[aria-label^="Add "], .route-map button[aria-label^="Stop "]')].filter((b) => getComputedStyle(b).display !== "none").map((b) => { const r = b.firstElementChild.getBoundingClientRect(); return { label: b.getAttribute("aria-label"), x: r.left + r.width / 2, y: r.top + r.height / 2 }; })`);
      for (const [i, a] of pins.entries()) {
        assert.doesNotMatch(a.label, /Phuket|Krabi|Koh /);
        for (const b of pins.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 39, `${a.label} and ${b.label} are too close`);
      }
      await page.shot("after-suggested-places");
      await page.run(`${offered}[0].click()`);
      await page.until(`document.querySelectorAll('.route-map button[aria-label^="Stop "]').length === 5 && document.body.textContent.includes("1 night too many")`);
      await page.run(`[...document.querySelectorAll('button[aria-label^="Remove "]')].at(-1).click()`);
      await page.until(`![...document.querySelectorAll("[aria-label=Itinerary] header [role=status]")].some((e) => e.textContent)`);
      await page.run(`document.querySelector('button[aria-label^="Remove "]').click()`);
      await page.until(`document.body.textContent.includes("3 nights short") && document.body.textContent.includes("Your route · 9 nights")`);
      assert.deepEqual(page.errors, []);
    }],
    ["sign-in: both buttons in view without scrolling, and the two headings level on wider screens", async () => {
      for (const [width, height] of [[390, 844], [390, 664], [768, 1024], [1280, 720], [1440, 900], [1920, 1080]]) {
        const page = await open({ width, height, touch: width < 768 });
        await page.call("Network.clearBrowserCookies");
        await page.goto("/sign-in");
        const seen = await page.run(`(() => {
          const box = (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height, width: r.width, middle: (r.left + r.right) / 2 }; };
          const button = (text) => box([...document.querySelectorAll("main button")].find((b) => b.textContent.trim() === text));
          const suitcase = document.querySelector('img[src="/suitcase.svg"]');
          return { google: button("Continue with Google"), email: button("Email me a sign-in link"), left: box(document.querySelector("h1")), right: box(document.querySelector("h2")), suitcase: box(suitcase), text: box(document.querySelector("h1 + p")), panel: box(suitcase.parentElement.parentElement), wide: document.documentElement.scrollWidth };
        })()`);
        const at = `${width}×${height}: ${JSON.stringify(seen)}`;
        assert.ok(seen.google.top > seen.right.bottom && seen.email.top > seen.google.bottom && seen.email.bottom <= height, `a button is out of view at ${at}`);
        assert.ok(seen.wide <= width, `wider than the screen at ${at}`);
        if (width >= 768) {
          assert.ok(Math.abs(seen.left.top - seen.right.top) < 1, `the headings aren't level at ${at}`);
          const { suitcase, panel, text } = seen;
          // Drawn whole in its box, standing on the box's bottom edge.
          const drawn = Math.min(suitcase.width, (suitcase.height * 512) / 614);
          const top = suitcase.bottom - (drawn * 614) / 512;
          assert.ok(Math.abs(panel.bottom - suitcase.bottom) < 0.5, `a gap under the suitcase at ${at}`);
          assert.ok(top - text.bottom >= 24, `the suitcase is on the text at ${at}`);
          assert.ok(Math.abs(suitcase.middle - panel.middle) < 1, `the suitcase isn't in the middle at ${at}`);
          assert.ok(height >= 900 && width >= 1440 ? Math.abs(drawn - 400) < 2 : drawn >= 240, `the suitcase is ${drawn} px wide at ${at}`);
        } else assert.equal(seen.suitcase.height, 0);
        assert.deepEqual(page.errors, []);
        await page.shot(`sign-in-${width}x${height}`);
      }
    }],
    ["sign-in: the emailed code, wrong and then right, typed on the page that asked for it", async () => {
      const page = await open();
      await page.call("Network.clearBrowserCookies");
      await page.goto("/sign-in");
      const fill = async (selector, text) => {
        await page.run(`document.querySelector('${selector}').select()`);
        await page.call("Input.insertText", { text });
        await page.run(`document.querySelector('${selector}').form.requestSubmit()`);
      };
      await page.until(`Object.keys(document.querySelector("form") ?? {}).some((k) => k.startsWith("__reactProps"))`);
      await fill("input[type=email]", "browser@example.com");
      await page.until(`document.querySelector("input[autocomplete=one-time-code]") !== null`);
      await page.shot("sign-in-code");
      const code = lastCode();
      await fill("input[autocomplete=one-time-code]", code === "000000" ? "000001" : "000000");
      await page.until(`document.querySelector("main [role=alert]")?.textContent.includes("That code didn’t work")`);
      await page.shot("sign-in-wrong-code");
      assert.ok(await page.run("document.documentElement.scrollWidth <= innerWidth"), "wider than the phone");
      await fill("input[autocomplete=one-time-code]", `${code.slice(0, 3)} ${code.slice(3)}`);
      await page.until(`location.pathname === "/trips"`);
      assert.deepEqual(page.errors, []);
      if (shots) {
        await page.run(`document.documentElement.innerHTML = ${JSON.stringify(lastHtml())}`);
        await page.shot("sign-in-email");
      }
    }],
  ];

  let failed = 0;
  try {
    // Each has a page of its own, but a hidden page's timers are slowed: one at a time.
    for (const [name, check] of checks.filter(([name]) => name.includes(only))) {
      try {
        await check();
        console.log(`  ok    ${name}`);
      } catch (error) {
        failed++;
        console.log(`  FAIL  ${name}\n        ${error.message.split("\n").slice(0, 8).join("\n        ")}`);
      }
    }
  } finally {
    await chrome.stop();
  }
  return failed;
}
