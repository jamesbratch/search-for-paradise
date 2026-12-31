// Makes the home page's photo from one of ours: npm run build:hero -- reports/photos/beach.jpg "What it shows"
// Two crops as WebP, for phones and for wider screens, in public/hero/, and src/data/hero.json,
// which puts them on the page: commit both. sharp comes with Next.js; it leaves out the
// photo's own data, such as where it was taken.

import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const [file, alt] = process.argv.slice(2);
if (!file || !alt) throw new Error('Say which photo and what it shows: npm run build:hero -- reports/photos/beach.jpg "Longtail boats at Railay"');

/** Widths for 2x and 3x phones, and for wider screens. The hero is about this shape on each. */
const CROPS = { phone: { ratio: 1.1, widths: [800, 1200] }, wide: { ratio: 2.4, widths: [1280, 1920, 2560] } };

await mkdir("public/hero", { recursive: true });
const { autoOrient } = await sharp(file).metadata();
const hero = { alt };
for (const [crop, { ratio, widths }] of Object.entries(CROPS)) {
  // Never larger than the photo is.
  const most = Math.min(autoOrient.width, autoOrient.height * ratio);
  const made = widths.filter((w) => w <= most);
  hero[crop] = made.length ? made : [Math.floor(most)];
  for (const width of hero[crop]) {
    const { size } = await sharp(file).autoOrient()
      .resize({ width, height: Math.round(width / ratio), fit: "cover", position: "attention" })
      .webp({ quality: 68, effort: 6 }).toFile(`public/hero/${crop}-${width}.webp`);
    console.log(`public/hero/${crop}-${width}.webp ${Math.round(size / 1024)} KB`);
  }
}
await writeFile("src/data/hero.json", `${JSON.stringify(hero, null, 2)}\n`);
