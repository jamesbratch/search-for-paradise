// SERVER ONLY. The emails we send, through Resend.

import { escapeHtml } from "../escape-html";
import type { Feedback } from "../feedback/service";
import { LINK_MINUTES } from "./limits";

const FROM = "Search for Paradise <signin@searchforparadise.com>";
const FEEDBACK_FROM = "Search for Paradise feedback <feedback@searchforparadise.com>";
export const CONTACT_EMAIL = "hello@searchforparadise.com";
const TIMEOUT_MS = 10_000;

/** As text and as HTML, saying the same. No pictures and no outside files: they make junk filters warier. */
export function signInEmail(url: string, code: string) {
  const [intro, or, terms, ignore] = [
    "Your code to sign in to Search for Paradise:",
    "Type it on the page where you asked for it, or sign in with this link instead:",
    `The code and the link work once, for ${LINK_MINUTES} minutes. Don’t give either to anyone.`,
    "If you didn’t ask for this email, ignore it. Nobody can sign in without the code or the link.",
  ];
  return {
    subject: "Your Search for Paradise sign-in link",
    text: `${intro}\n\n${code}\n\n${or}\n\n${url}\n\n${terms}\n\n${ignore}\n`,
    html: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your Search for Paradise sign-in link</title></head>
<body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#0f172a;background:#ffffff">
<p>${intro}</p>
<p style="margin:16px 0;font-size:36px;line-height:1.2;font-weight:bold;letter-spacing:6px">${code}</p>
<p>${or}</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0f766e;color:#ffffff;font-weight:bold;text-decoration:none">Sign in</a></p>
<p>Or copy this address into your browser:<br><span style="word-break:break-all">${escapeHtml(url)}</span></p>
<p>${terms}</p>
<p>${ignore}</p>
</body>
</html>
`,
  };
}

/** Throws when Resend doesn't take the email. The error never holds what is in it. */
async function send(apiKey: string, kind: string, email: { from: string; to: string[]; reply_to?: string; subject: string; text: string; html?: string }): Promise<void> {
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

export const sendSignInEmail = (apiKey: string, email: string, url: string, code: string) =>
  send(apiKey, "sign-in", { from: FROM, to: [email], reply_to: CONTACT_EMAIL, ...signInEmail(url, code) });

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
