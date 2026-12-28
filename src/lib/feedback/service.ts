// SERVER ONLY. Keeps feedback in the database and emails it to us.

import { randomUUID } from "node:crypto";
import type { Database } from "../accounts/database";

/** A day's most, from everyone together, so a flood can't fill the database. */
export const MAX_A_DAY = 200;
/** Emails share Resend's daily allowance with sign-in links, which matter more. The rest is only stored. */
export const MAX_EMAILS_A_DAY = 30;

export type Feedback = { message: string; rating: number | null; page: string; browser: string; email: string | null };

export function createFeedback({ db, deliver, now = () => new Date() }: { db: Database; deliver(feedback: Feedback, isLast: boolean): Promise<void>; now?: () => Date }) {
  return {
    /** Stored: "sent", even when the email fails. */
    async submit(feedback: Feedback): Promise<"sent" | "busy"> {
      const time = now();
      const dayAgo = new Date(time.getTime() - 24 * 60 * 60 * 1000).toISOString();
      const { count } = (await db.prepare("SELECT count(*) AS count FROM feedback WHERE created > ?").bind(dayAgo).first<{ count: number }>())!;
      if (count >= MAX_A_DAY) return "busy";
      const { message, rating, page, browser, email } = feedback;
      await db
        .prepare("INSERT INTO feedback (id, created, message, rating, page_path, browser, email) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(randomUUID(), time.toISOString(), message, rating, page, browser, email)
        .run();
      if (count < MAX_EMAILS_A_DAY) {
        // Whatever refused it has logged why.
        await deliver(feedback, count === MAX_EMAILS_A_DAY - 1).catch(() => {});
      }
      return "sent";
    },
  };
}

export type FeedbackBox = ReturnType<typeof createFeedback>;

/** The privacy notice says 12 months. */
export async function deleteOldFeedback(db: Database, now = new Date()): Promise<void> {
  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(now.getUTCFullYear() - 1);
  await db.prepare("DELETE FROM feedback WHERE created < ?").bind(yearAgo.toISOString()).run();
}
