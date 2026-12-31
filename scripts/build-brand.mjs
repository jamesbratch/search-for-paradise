// Makes the logo and icon files in public/ from the originals in brand/: npm run build:brand
// Only resizes, crops and converts; the artwork itself is never changed. Run it after replacing an
// original, and commit what it writes. sharp comes with Next.js.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const LOGO = await readFile("brand/logo.png");
const ICON = await readFile("brand/favicon.png");
const png = (image) => image.png({ compressionLevel: 9 }).toBuffer();
const icon = (size) => png(sharp(ICON).resize(size, size));
await mkdir("public", { recursive: true });

// LOGO_WIDTH in src/components/SiteLogo.tsx, for 1x, 2x and 3x screens.
for (const scale of [1, 2, 3]) await writeFile(`public/logo-${scale}x.png`, await png(sharp(LOGO).resize(228 * scale)));

// The whole suitcase at the logo's right end, for the sign-in page (the favicon's is cut off): cropped, and enlarged for sharp
// screens, as the original is only 295 pixels tall.
await writeFile("public/suitcase.webp", await sharp(LOGO).extract({ left: 1892, top: 195, width: 151, height: 298 }).resize({ height: 900 }).webp({ quality: 88 }).toBuffer());

await writeFile("public/icon.png", await icon(32));
await writeFile("public/icon-192.png", await icon(192));
await writeFile("public/icon-512.png", await icon(512));
// iPhones paint see-through parts black, which would hide the black outline.
await writeFile("public/apple-touch-icon.png", await png(sharp(ICON).resize(180, 180).flatten({ background: "#ffffff" })));

// favicon.ico: a list of PNGs, each with a 16-byte entry in front.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(icon));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
images.forEach((image, i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(sizes[i], at);
  head.writeUInt8(sizes[i], at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(image.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += image.length;
});
await writeFile("public/favicon.ico", Buffer.concat([head, ...images]));
