import { describe, expect, it, vi } from "vitest";
import type { Place } from "../types";
import { BLOCK_WAIT_MS, createBlockGate, MAX_BLOCK_WAIT_MS } from "./block-gate";
import { timetablePage } from "./fixtures/page";
import { createNameStore } from "./name-store";
import { createTimetableService } from "./service";

const HOUR = 60 * 60 * 1000;
const place = (id: string, name: string): Place =>
  ({ id, name, countryCode: "TH", country: "", lat: 0, lng: 0, kind: "agoda", coverage: "map-hotels", agodaCityId: 1 }) as Place;
const SUNNY = place("sunny", "Sunny Bay");
const PALM = place("palm", "Palm Beach");
const OTHER = place("other", "Other Town");

/** A clock, a log and a gate to share. */
function setup() {
  let now = Date.parse("2026-12-22T00:00:00Z");
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);
  const gate = createBlockGate({ now: () => now, log });
  return { gate, lines, log, now: () => now, wait: (ms: number) => (now += ms) };
}

/** 12Go answering every request with `status`, plus headers. Counts requests. */
function twelveGo(reply: () => { status: number; body: string; headers?: Record<string, string> }) {
  const fetchFn = vi.fn(async () => {
    const { status, body, headers } = reply();
    return new Response(body, { status, headers });
  });
  return fetchFn;
}

describe("block back-off", () => {
  it("waits 6 h, then 12 h, 24 h and 48 h on blocks in a row, never more", () => {
    const { gate, lines, wait } = setup();
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      gate.block("HTTP 403");
      expect(gate.isOpen()).toBe(false);
      const hours = Number(/for (\d+) h/.exec(lines.at(-1)!)![1]);
      waits.push(hours);
      wait(hours * HOUR);
      expect(gate.isOpen()).toBe(true);
    }
    expect(waits).toEqual([6, 12, 24, 48, 48]);
    expect(BLOCK_WAIT_MS).toBe(6 * HOUR);
    expect(MAX_BLOCK_WAIT_MS).toBe(48 * HOUR);
    expect(lines[0]).toMatch(/^\[12go\] blocked \(HTTP 403\): no requests to 12Go for 6 h, until 2026-12-22T06:00:00.000Z \(block 1 in a row\)$/);
  });

  it("starts again at 6 h once 12Go answers normally", () => {
    const { gate, lines, wait } = setup();
    gate.block("HTTP 403");
    wait(6 * HOUR);
    gate.block("HTTP 403");
    wait(12 * HOUR);
    gate.answered();
    gate.block("waf challenge");
    expect(lines.at(-1)).toContain("for 6 h");
  });

  it("counts blocks that arrive together, while already waiting, as one", () => {
    const { gate, lines } = setup();
    gate.block("HTTP 403");
    gate.block("HTTP 403");
    expect(lines).toHaveLength(1);
  });

  it("stops every 12Go request, timetables and name lookups alike, after a timetable is blocked", async () => {
    const { gate, lines, log, now, wait } = setup();
    let status = 403;
    const fetchFn = twelveGo(() => ({ status, body: "Forbidden" }));
    const names = createNameStore({ entries: new Map(), fetchFn: fetchFn as unknown as typeof fetch, now, log, gate });
    const service = createTimetableService({ fetchFn: fetchFn as unknown as typeof fetch, now, log, names, gate });

    expect(await service.getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "blocked" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(lines.some((l) => l.startsWith("[12go] blocked (HTTP 403)"))).toBe(true);

    // Another leg, and a name lookup for a third place: nothing is sent.
    expect(await service.getTimetable(SUNNY, OTHER)).toEqual({ status: "error", reason: "blocked" });
    expect(names.ensure(OTHER)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Just before the 6 hours are up: still nothing. After: asked again.
    wait(6 * HOUR - 1);
    expect(names.ensure(OTHER)).toBeNull();
    wait(1);
    status = 200;
    fetchFn.mockImplementation(async () => new Response(timetablePage("sunny-bay", "palm-beach")));
    expect((await service.getTimetable(SUNNY, PALM)).status).toBe("ok");
  });

  it("stops every 12Go request after a name lookup meets a WAF challenge", async () => {
    const { gate, lines, log, now } = setup();
    const fetchFn = twelveGo(() => ({ status: 202, body: "", headers: { "x-amzn-waf-action": "challenge" } }));
    const names = createNameStore({ entries: new Map(), fetchFn: fetchFn as unknown as typeof fetch, now, log, gate });
    const service = createTimetableService({ fetchFn: fetchFn as unknown as typeof fetch, now, log, names, gate });

    await names.ensure(OTHER);
    expect(lines.some((l) => /^\[12go\] blocked \(HTTP 202, waf challenge\): .* 6 h/.test(l))).toBe(true);
    const sent = fetchFn.mock.calls.length;
    expect(await service.getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "blocked" });
    expect(names.ensure(PALM)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(sent);
  });
});
