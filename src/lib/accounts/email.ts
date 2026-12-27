// SERVER ONLY. The sign-in email, sent through Resend.

import { LINK_MINUTES } from "./limits";

const FROM = "Search for Paradise <signin@searchforparadise.com>";
export const CONTACT_EMAIL = "hello@searchforparadise.com";
const TIMEOUT_MS = 10_000;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function signInEmail(url: string) {
  const [intro, terms, ignore] = [
    "Use this link to sign in to Search for Paradise:",
    `It works once, for ${LINK_MINUTES} minutes.`,
    "If you didn’t ask for it, ignore this email. Nobody can sign in without the link.",
  ];
  return {
    subject: "Sign in to Search for Paradise",
    text: `${intro}\n\n${url}\n\n${terms}\n\n${ignore}\n`,
    html: `<p>${intro}</p><p><a href="${escapeHtml(url)}">Sign in</a></p><p>${terms}</p><p>${ignore}</p>`,
  };
}

/** Throws when Resend doesn't take the email. The error never holds the address or the link. */
export async function sendSignInEmail(apiKey: string, email: string, url: string): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Never forward the key to wherever a redirect points.
    redirect: "manual",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [email], reply_to: CONTACT_EMAIL, ...signInEmail(url) }),
  });
  await response.body?.cancel();
  if (response.ok) return;
  console.error(`[accounts] Resend refused a sign-in email: ${response.status}`);
  throw new Error("sign-in email not sent");
}
