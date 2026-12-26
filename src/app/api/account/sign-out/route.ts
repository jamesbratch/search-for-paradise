import { write } from "@/lib/accounts/http";

export const POST = (request: Request) => write(request, "account", (accounts) => accounts.signOut(request));
