// SERVER ONLY. The emails we send, through Resend.

import type { Feedback } from "../feedback/service";
import { LINK_MINUTES } from "./limits";

const FROM = "Search for Paradise <signin@searchforparadise.com>";
const FEEDBACK_FROM = "Search for Paradise feedback <feedback@searchforparadise.com>";
export const CONTACT_EMAIL = "hello@searchforparadise.com";
const TIMEOUT_MS = 10_000;

export function signInEmail(url: string) {
  const [intro, terms, ignore] = [
    "Use this link to sign in to Search for Paradise:",
    `It works once, for ${LINK_MINUTES} minutes.`,
    "If you didn’t ask for it, ignore this email. Nobody can sign in without the link.",
  ];
  return {
    subject: "Sign in to Search for Paradise",
    text: `${intro}\n\n${url}\n\n${terms}\n\n${ignore}\n`,
  };
}

/** Plain text only. Throws when Resend doesn't take the email. The error never holds what is in it. */
async function send(apiKey: string, kind: string, email: { from: string; to: string[]; reply_to?: string; subject: string; text: string }): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Never forward the key to wherever a redirect points.
    redirect: "manual",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(email),
  });
  await response.body?.cancel();
  if (response.ok) return;
  console.error(`[accounts] Resend refused a ${kind} email: ${response.status}`);
  throw new Error(`${kind} email not sent`);
}

export const sendSignInEmail = (apiKey: string, email: string, url: string) =>
  send(apiKey, "sign-in", { from: FROM, to: [email], reply_to: CONTACT_EMAIL, ...signInEmail(url) });

/** To us. A reply goes to the person, if they gave an address. */
export const sendFeedbackEmail = (apiKey: string, { message, rating, page, browser, email }: Feedback, isLast: boolean) =>
  send(apiKey, "feedback", {
    from: FEEDBACK_FROM,
    to: [CONTACT_EMAIL],
    ...(email && { reply_to: email }),
    subject: `Feedback on ${page}${rating ? ` (${rating}/5)` : ""}`,
    text: [
      message,
      [`Rating: ${rating ? `${rating} out of 5` : "none"}`, `Page: ${page}`, `Browser: ${browser}`, `Reply to: ${email ?? "no address given"}`].join("\n"),
      ...(isLast ? ["This is today’s last feedback email. Any more is only in the database (docs/feedback.md)."] : []),
    ].join("\n\n---\n"),
  });
