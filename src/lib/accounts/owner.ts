// SERVER ONLY. Who may see the private pages: whoever signs in as us.

import type { Session } from "./service";

export const OWNER_EMAIL = "hello@searchforparadise.com";

/** Only with an address that was proved: by a sign-in email, or by Google. */
export const isOwner = (session: Session | null) =>
  session !== null && session.emailVerified && session.email.toLowerCase() === OWNER_EMAIL;
