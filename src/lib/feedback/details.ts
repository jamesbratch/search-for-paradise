// What goes with a feedback message by itself. The form shows it, word for word.

export const MAX_LENGTH = { tryingTo: 500, message: 4000, email: 254, page: 200, browser: 60 };

/** The page without what its address may hold: a trip's dates and places, or a share link's secret. */
export const pagePath = (path: string) =>
  path
    .split(/[?#]/)[0]
    .replace(/^\/shared\/.+/, "/shared/…")
    .slice(0, MAX_LENGTH.page);

const BROWSERS: [name: string, version: RegExp][] = [
  // Each also says it is one of those below it.
  ["Edge", /Edg(?:e|A|iOS)?\/(\d+)/],
  ["Opera", /OPR\/(\d+)/],
  ["Samsung Internet", /SamsungBrowser\/(\d+)/],
  ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
  ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
  ["Safari", /Version\/(\d+).*Safari/],
];
const SYSTEMS: [name: string, mark: RegExp][] = [
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["Android", /Android/],
  ["Windows", /Windows/],
  ["Mac", /Mac OS X/],
  ["Linux", /Linux/],
];

/** "Safari 27 on iPhone", from the long text a browser says about itself. */
export function browserType(userAgent: string): string {
  const browser = BROWSERS.map(([name, version]) => [name, version.exec(userAgent)?.[1]]).find(([, version]) => version);
  const system = SYSTEMS.find(([, mark]) => mark.test(userAgent))?.[0];
  return `${browser?.join(" ") ?? "Another browser"}${system ? ` on ${system}` : ""}`;
}
