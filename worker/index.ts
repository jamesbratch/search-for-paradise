// The Cloudflare Worker: vinext serves the app, and SharedState holds what every
// server must agree on.

import handler from "vinext/server/fetch-handler";

export { SharedState } from "./shared-state";
export default handler;
