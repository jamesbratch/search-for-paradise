import { DurableObject } from "cloudflare:workers";
import learnedNames from "../data/12go-names-learned.json";
import { getAiProvider, type WorkersAi } from "../src/lib/ai";
import type { FlightEnd } from "../src/lib/flights/airports";
import { createFlightService, type FlightQuery } from "../src/lib/flights/service";
import { getPlace, placeEntries } from "../src/lib/place-index";
import { roadLegs } from "../src/lib/roads/legs";
import { createRoadService } from "../src/lib/roads/service";
import type { IdeasRequest } from "../src/lib/suggest/describe";
import { createIdeasService } from "../src/lib/suggest/ideas";
import type { SuggestRequest } from "../src/lib/suggest/options";
import { createSuggestionService, dailyCapFrom } from "../src/lib/suggest/service";
import { checkLearnedNames, mergeLearnedNames } from "../src/lib/timetable/learned-names-check";
import { createCodeGuard } from "../src/lib/accounts/code-guard";
import { createLoginGuard } from "../src/lib/preview-lock";
import { fileNames } from "../src/lib/timetable/name-store";
import { isTurnedOn } from "../src/lib/timetable/service";
import { type AdminView, createTwelveGo } from "../src/lib/timetable/twelve-go";
import { createStoredLimiter } from "../src/lib/rate-limit";
import { airportsWithin, flightEndsFor, transportFor } from "../src/lib/transport";
import { createSqlStore } from "./sql-store";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sign-in links one email address may be sent in an hour, whoever asks. */
export const LINKS_PER_ADDRESS = 5;
const HOUR_MS = 60 * 60 * 1000;

/** One object per outside service, so a slow one never holds up the others, and one for wrong passwords, sign-in links and codes. */
export type SharedStateName = "12go" | "flights" | "roads" | "suggest" | "login";

/**
 * The services whose caches, caps and 12Go block must be the same for every visitor.
 * There is one copy of each object in the world, so the services run inside it: their
 * finished answers go to its database, and visitors asking for the same thing at once
 * share one request, which Workers allows only inside a Durable Object. An unfinished
 * request (a background 12Go name lookup) keeps the object alive for up to 15 minutes.
 */
export class SharedState extends DurableObject<Env> {
  private store = createSqlStore(this.ctx.storage.sql);
  private logins = createLoginGuard(this.store);
  private links = createStoredLimiter(this.store, "link", LINKS_PER_ADDRESS, HOUR_MS);
  private codes = createCodeGuard(this.store);
  private twelveGo?: ReturnType<typeof createTwelveGo>;
  private flights?: ReturnType<typeof createFlightService>;
  private roads?: ReturnType<typeof createRoadService>;
  private tripIdeas?: ReturnType<typeof createIdeasService>;
  private suggestions?: ReturnType<typeof createSuggestionService>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + DAY_MS);
    });
  }

  /** Once a day: deletes what has expired, including the addresses in daily limits. */
  async alarm() {
    this.store.deleteExpired(Date.now());
    await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
  }

  /** Keys and settings, which cloudflare.config.ts declares only for local runs. */
  private get settings() {
    return this.env as unknown as Record<string, string | undefined>;
  }

  async loginLocked(visitor: string) {
    return this.logins.isLocked(visitor);
  }

  async loginFailed(visitor: string) {
    return this.logins.failed(visitor);
  }

  /** `key` is a keyed hash of the address, never the address. */
  async linkAllowed(key: string) {
    return this.links(key);
  }

  /** The same `key`. Counted by src/lib/accounts/code-guard.ts. */
  async tryCode(key: string, visitor: string) {
    return this.codes.tryCode(key, visitor);
  }

  async codeWorked(key: string, visitor: string) {
    this.codes.codeWorked(key, visitor);
  }

  private get go() {
    return (this.twelveGo ??= createTwelveGo({
      entries: mergeLearnedNames(fileNames, checkLearnedNames(learnedNames, (id) => getPlace(id)?.name)),
      store: this.store,
    }));
  }

  async timetable(fromId: string, toId: string) {
    return this.go.timetable(getPlace(fromId)!, getPlace(toId)!);
  }

  /** The cron run, if turned on: looks up one place's 12Go name at most, in under 12 minutes. */
  async resolveNext() {
    if (!isTurnedOn(this.settings.TWELVE_GO_RESOLVER)) return;
    await this.go.resolveNext();
  }

  /** The cron run, if turned on: asks 12Go for one timetable at most, so that visitors find it stored. */
  async warmTimetables() {
    if (!isTurnedOn(this.settings.TWELVE_GO_PREFETCH)) return;
    await this.go.warmTimetables();
  }

  async twelveGoExport(view: AdminView) {
    return this.go.adminExport(view);
  }

  private get flightService() {
    return (this.flights ??= createFlightService({ env: this.settings, store: this.store }));
  }

  async flightPreview(query: FlightQuery) {
    return this.flightService.getFlightPreview(query);
  }

  async directAirports(from: FlightEnd, market: string) {
    return this.flightService.getDirectAirports(from, market);
  }

  private get roadService() {
    return (this.roads ??= createRoadService({ env: this.settings, store: this.store }));
  }

  async road(fromId: string, toId: string) {
    return this.roadService.getRoad(getPlace(fromId)!, getPlace(toId)!);
  }

  /** The cron run: looks up five road legs without an answer at most. */
  async warmRoads() {
    await this.roadService.warm(roadLegs());
  }

  /** For both ways to ask the AI: one store, so they share its limits. */
  private get ai() {
    const worker = { ai: this.env.AI as unknown as WorkersAi | undefined, store: this.store };
    return {
      getProvider: () => getAiProvider(this.settings, worker),
      entries: placeEntries,
      dailyCap: dailyCapFrom(this.settings.SUGGEST_DAILY_CAP),
      store: this.store,
    };
  }

  async suggest(request: SuggestRequest, visitor: string) {
    this.suggestions ??= createSuggestionService(this.ai);
    return this.suggestions(request, visitor);
  }

  private get ideaService() {
    return (this.tripIdeas ??= createIdeasService({
      ...this.ai,
      data: {
        transportOf: transportFor,
        flightEndsOf: flightEndsFor,
        airportsOf: airportsWithin,
        // Asked in the "flights" object, which keeps the answers and the daily cap.
        directAirports: async (from, market) =>
          (this.env.SHARED as unknown as DurableObjectNamespace<SharedState>).getByName("flights").directAirports(from, market),
      },
    }));
  }

  async understand(text: string, visitor: string) {
    return this.ideaService.understand(text, visitor);
  }

  async ideas(request: IdeasRequest, visitor: string) {
    return this.ideaService.ideas(request, visitor);
  }
}
