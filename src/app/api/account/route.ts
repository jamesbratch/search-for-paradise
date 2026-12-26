import { answer, signedInWrite } from "@/lib/accounts/http";

/** DELETE /api/account deletes the account and everything in it, soon after a sign-in only. */
export const DELETE = (request: Request) =>
  signedInWrite(request, async (accounts, session) => {
    if (!(await accounts.deleteAccount(session))) return answer({ error: "sign-in-again" }, 403);
    const done = await accounts.signOut(request); // clears the cookie
    return new Response(null, { status: 204, headers: done.headers });
  });
