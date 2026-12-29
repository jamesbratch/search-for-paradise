// SERVER ONLY. Saved trips and their share links. Every query on a trip names its owner.

import { randomBytes, randomUUID } from "node:crypto";
import type { Database } from "./database";

export const MAX_SAVED_TRIPS = 100;

export type SavedTrip = {
  id: string;
  title: string;
  /** What follows "/trip?". */
  tripUrl: string;
  updated: string;
  /** Null when the trip isn't shared. */
  shareToken: string | null;
};

const ACTIVE = "revoked IS NULL AND (expires IS NULL OR expires > ?)";

export function createTripStore(db: Database, now = () => new Date().toISOString()) {
  const activeToken = async (userId: string, tripId: string) =>
    (
      await db
        .prepare(`SELECT token FROM share_links JOIN trips ON trips.id = trip_id WHERE trip_id = ? AND user_id = ? AND ${ACTIVE}`)
        .bind(tripId, userId, now())
        .first<{ token: string }>()
    )?.token ?? null;

  return {
    /** The saved trip, already there or new; null when the list is full. */
    async save(userId: string, title: string, tripUrl: string): Promise<{ id: string; isNew: boolean } | null> {
      const time = now();
      const { meta } = await db
        .prepare(
          `INSERT INTO trips (id, user_id, title, trip_url, created, updated) SELECT ?, ?, ?, ?, ?, ?
           WHERE (SELECT count(*) FROM trips WHERE user_id = ?) < ? ON CONFLICT (user_id, trip_url) DO NOTHING`,
        )
        .bind(randomUUID(), userId, title, tripUrl, time, time, userId, MAX_SAVED_TRIPS)
        .run();
      const saved = await db.prepare("SELECT id FROM trips WHERE user_id = ? AND trip_url = ?").bind(userId, tripUrl).first<{ id: string }>();
      return saved && { id: saved.id, isNew: meta.changes > 0 };
    },

    async list(userId: string): Promise<SavedTrip[]> {
      const { results } = await db
        .prepare(
          `SELECT id, title, trip_url AS tripUrl, updated,
             (SELECT token FROM share_links WHERE trip_id = trips.id AND ${ACTIVE} LIMIT 1) AS shareToken
           FROM trips WHERE user_id = ? ORDER BY created DESC, id`,
        )
        .bind(now(), userId)
        .all<SavedTrip>();
      return results;
    },

    async get(userId: string, tripId: string): Promise<{ id: string; title: string; tripUrl: string } | null> {
      return db.prepare("SELECT id, title, trip_url AS tripUrl FROM trips WHERE id = ? AND user_id = ?").bind(tripId, userId).first();
    },

    /** "same" when another saved trip already is this one; null when the user has no such trip. */
    async update(userId: string, tripId: string, title: string, tripUrl: string): Promise<"saved" | "same" | null> {
      // IGNORE: the unique index on a user's trips leaves the row as it was.
      const { meta } = await db
        .prepare("UPDATE OR IGNORE trips SET title = ?, trip_url = ?, updated = ? WHERE id = ? AND user_id = ?")
        .bind(title, tripUrl, now(), tripId, userId)
        .run();
      if (meta.changes > 0) return "saved";
      return (await this.get(userId, tripId)) ? "same" : null;
    },

    /** False when the user has no such trip. */
    async rename(userId: string, tripId: string, title: string): Promise<boolean> {
      const { meta } = await db
        .prepare("UPDATE trips SET title = ?, updated = ? WHERE id = ? AND user_id = ?")
        .bind(title, now(), tripId, userId)
        .run();
      return meta.changes > 0;
    },

    async remove(userId: string, tripId: string): Promise<void> {
      await db.batch([
        db.prepare("DELETE FROM share_links WHERE trip_id IN (SELECT id FROM trips WHERE id = ? AND user_id = ?)").bind(tripId, userId),
        db.prepare("DELETE FROM trips WHERE id = ? AND user_id = ?").bind(tripId, userId),
      ]);
    },

    /** The trip's share link: the working one, or a new one. Null when the user has no such trip. */
    async share(userId: string, tripId: string): Promise<{ token: string; isNew: boolean } | null> {
      const time = now();
      const { meta } = await db
        .prepare(
          `INSERT INTO share_links (token, trip_id, created) SELECT ?, id, ? FROM trips
           WHERE id = ? AND user_id = ? AND NOT EXISTS (SELECT 1 FROM share_links WHERE trip_id = trips.id AND ${ACTIVE})`,
        )
        .bind(randomBytes(32).toString("base64url"), time, tripId, userId, time)
        .run();
      const token = await activeToken(userId, tripId);
      return token ? { token, isNew: meta.changes > 0 } : null;
    },

    /** Stops every link to the trip, for good: sharing again makes a new one. */
    async unshare(userId: string, tripId: string): Promise<void> {
      await db
        .prepare("UPDATE share_links SET revoked = ? WHERE revoked IS NULL AND trip_id IN (SELECT id FROM trips WHERE id = ? AND user_id = ?)")
        .bind(now(), tripId, userId)
        .run();
    },

    /** What anyone with the link may see. Nothing about the owner. */
    async shared(token: string): Promise<{ title: string; tripUrl: string } | null> {
      return db
        .prepare(`SELECT title, trip_url AS tripUrl FROM share_links JOIN trips ON trips.id = trip_id WHERE token = ? AND ${ACTIVE}`)
        .bind(token, now())
        .first();
    },

    /** The trip behind a share link, when it is the user's own. */
    async ownShared(userId: string, token: string): Promise<string | null> {
      const trip = await db
        .prepare("SELECT trips.id FROM share_links JOIN trips ON trips.id = trip_id WHERE token = ? AND user_id = ?")
        .bind(token, userId)
        .first<{ id: string }>();
      return trip?.id ?? null;
    },
  };
}

/** Sign-in links and codes not used yet. A link holds the address inside its JSON; a code, in its name. */
const pendingSignIns = (db: Database, email: string) =>
  db
    .prepare('DELETE FROM "verification" WHERE "identifier" = ? OR instr("value", ?) > 0')
    .bind(`sign-in-otp-${email}`, `"email":${JSON.stringify(email)}`);

/** Once someone is signed in: the link and the code of one email are used up together. */
export async function forgetPendingSignIns(db: Database, userId: string): Promise<void> {
  const user = await db.prepare('SELECT email FROM "user" WHERE id = ?').bind(userId).first<{ email: string }>();
  if (user) await pendingSignIns(db, user.email).run();
}

/** Everything held about one person, all or nothing. */
export async function deleteUser(db: Database, userId: string, email: string): Promise<void> {
  const by = (sql: string, value: string) => db.prepare(sql).bind(value);
  await db.batch([
    by("DELETE FROM share_links WHERE trip_id IN (SELECT id FROM trips WHERE user_id = ?)", userId),
    by("DELETE FROM trips WHERE user_id = ?", userId),
    by('DELETE FROM "session" WHERE "userId" = ?', userId),
    by('DELETE FROM "account" WHERE "userId" = ?', userId),
    pendingSignIns(db, email),
    by('DELETE FROM "user" WHERE "id" = ?', userId),
  ]);
}

/** For the cron run: sessions, sign-in links and codes past their time. */
export async function deleteExpired(db: Database, now = new Date().toISOString()): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM "session" WHERE "expiresAt" < ?').bind(now),
    db.prepare('DELETE FROM "verification" WHERE "expiresAt" < ?').bind(now),
  ]);
}
