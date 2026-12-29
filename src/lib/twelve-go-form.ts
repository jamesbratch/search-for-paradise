// 12Go's official search form (from the affiliate dashboard's Search form constructor),
// for legs without a typical timetable. It runs only inside a sandboxed iframe
// (/embed/12go-form), in the traveller's browser, once they ask for it; our server
// never contacts 12Go for it. Safe for the browser and the server.

import { escapeHtml } from "./escape-html";
import { TWELVE_GO_AFFILIATE_ID } from "./timetable/names.mjs";

export const FORM_SCRIPT_URL = `https://cdn0.trainbusferry.com/tools/form/en/?id=${TWELVE_GO_AFFILIATE_ID}&domain=12go.asia`;

/** Bookings from leg cards show under this sub_id in 12Go's stats. a-z A-Z 0-9 -, no spaces. */
export const LEG_SUB_ID = "sfp-leg";

/** The only sub_ids the embed page accepts. */
export const FORM_SUB_IDS: readonly string[] = [LEG_SUB_ID];

export const EMBED_PATH = "/embed/12go-form";

/** The message the embed page posts to the trip page with its height. */
export const EMBED_HEIGHT_MESSAGE = "12go-form-height";

/** The one it posts when a search or a link opens 12Go: that it happened, not what for. */
export const EMBED_OPENED_MESSAGE = "12go-form-opened";

const MAX_NAME = 60;
const PLACE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u;
const SUB_ID = /^[A-Za-z0-9-]+$/;

/** The mandatory "Powered by 12Go system" link, with the same sub_id as the form. */
export const poweredByHref = (subId: string) =>
  `https://12go.asia/?z=${TWELVE_GO_AFFILIATE_ID}&sub_id=${encodeURIComponent(subId)}`;

/**
 * "Kuta (Lombok)" → "Kuta Lombok", "Hua Hin / Cha-am" → "Hua Hin": a plain name, as
 * the form's fields take, with only letters, digits, spaces and hyphens.
 */
export const formPlaceName = (name: string) =>
  name
    .split(" / ")[0]
    .replace(/[–—]/g, "-")
    .replace(/[^\p{L}\p{N} -]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME)
    .trim();

export type FormParams = { from: string; to: string; subId: string };

/**
 * The embed page's query, checked: from/to only letters, digits, spaces and hyphens
 * (at most 60), sub_id only one of ours. Null if anything else.
 */
export function parseFormParams(query: URLSearchParams): FormParams | null {
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "";
  const subId = query.get("sub_id") ?? "";
  const placeOk = (name: string) => name.length <= MAX_NAME && PLACE_NAME.test(name) && name.trim() === name;
  if (!placeOk(from) || !placeOk(to)) return null;
  if (!SUB_ID.test(subId) || !FORM_SUB_IDS.includes(subId)) return null;
  return { from, to, subId };
}

/** The iframe's address: our embed page with the leg's two places. */
export function formEmbedSrc({ from, to, subId }: FormParams) {
  const query = new URLSearchParams({ from: formPlaceName(from), to: formPlaceName(to), sub_id: subId });
  return `${EMBED_PATH}?${query}`;
}

/**
 * The script tag's attributes, as the constructor writes them (data-origin,
 * data-destination, data-sub_id confirmed from its output), plus data-adaptive="1":
 * the form script's own full-width mode (width 100%, height auto, fields stacked when
 * the frame is under 400px wide). data-width takes pixels only ("100%" became "100%px").
 */
export function formAttributes({ from, to, subId }: FormParams) {
  if (!SUB_ID.test(subId)) throw new Error("sub_id: a-z A-Z 0-9 - only");
  return {
    "data-one2go": TWELVE_GO_AFFILIATE_ID,
    "data-color": "default",
    "data-language": "en",
    "data-width": "250",
    "data-height": "320",
    "data-border": "1",
    "data-origin": formPlaceName(from),
    "data-destination": formPlaceName(to),
    "data-sub_id": subId,
    "data-domain": "12go.asia",
    "data-adaptive": "1",
  };
}

/**
 * The embed page: only the builder's embed and the mandatory "Powered by" link, plus a
 * few lines that tell the trip page how tall the form is, and when it opens 12Go (the
 * sandboxed frame has no same-origin access, so the trip page can't see either). The form's search and
 * every link open in a new tab.
 *
 * script[data-one2go]{display:block}: the form script calls jQuery 1.11's show() on its
 * own <script> tag. A script's default display is "none", so jQuery would make a helper
 * iframe to find a better one and read its document, which the sandbox (no
 * allow-same-origin) blocks: the script then stops before it wires up "Find Tickets".
 * With the tag already displayed (empty, no height), jQuery never needs the helper.
 */
export function embedHtml(params: FormParams) {
  const attributes = Object.entries(formAttributes(params))
    .map(([name, value]) => `${name}="${escapeHtml(value)}"`)
    .join(" ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<base target="_blank">
<title>Search on 12Go</title>
<style>html,body{margin:0;padding:0;overflow-x:hidden;background:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}script[data-one2go]{display:block;height:0}#one2go{box-sizing:border-box!important;max-width:100%!important}</style>
</head>
<body>
<script src="${escapeHtml(FORM_SCRIPT_URL)}" ${attributes}></script>
<div id="powered">Powered by <a href="${escapeHtml(poweredByHref(params.subId))}" target="_blank" rel="sponsored noopener noreferrer">12Go system</a></div>
<script>
(function () {
  var last = 0;
  function post() {
    var height = Math.ceil(document.body.scrollHeight);
    var all = document.body.getElementsByTagName("*");
    for (var i = 0; i < all.length; i++) {
      var r = all[i].getBoundingClientRect();
      if (r.height > 0 && r.width > 0) height = Math.max(height, Math.ceil(r.bottom + window.scrollY));
    }
    if (height !== last) { last = height; parent.postMessage({ type: "${EMBED_HEIGHT_MESSAGE}", height: height }, "*"); }
  }
  new ResizeObserver(post).observe(document.body);
  document.addEventListener("click", function () { setTimeout(post, 50); setTimeout(post, 400); }, true);
  document.addEventListener("input", function () { setTimeout(post, 600); setTimeout(post, 1500); }, true);
  setInterval(post, 1000);
  post();
  function opened() { parent.postMessage({ type: "${EMBED_OPENED_MESSAGE}" }, "*"); }
  window.addEventListener("submit", function (e) {
    // The form's own script stops a search without both places.
    setTimeout(function () { if (!e.defaultPrevented) opened(); }, 0);
  }, true);
  window.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest('a[target="_blank"]')) opened();
  }, true);
})();
</script>
</body>
</html>
`;
}
