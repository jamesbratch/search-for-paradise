import Link from "next/link";

/** The whole picture's width in CSS pixels; scripts/build-brand.mjs makes it for 1x, 2x and 3x screens. */
const LOGO_WIDTH = 228;

/**
 * The logo, which holds the site's name, leading home. The picture has empty space all round:
 * object-cover hides what is above and below, and the margin lines the letters up with the text.
 */
export function SiteLogo({ small = false }: { small?: boolean }) {
  return (
    <Link href="/" prefetch={false} className={`flex w-fit shrink-0 items-center ${small ? "h-10" : "h-11"}`}>
      {/* Made ready in each size, so there is nothing for next/image to do. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-1x.png"
        srcSet="/logo-1x.png 1x, /logo-2x.png 2x, /logo-3x.png 3x"
        width={LOGO_WIDTH}
        height={37}
        alt="Search for Paradise"
        className={`max-w-none object-cover object-[50%_45%] ${small ? "-ml-[11px] h-[30px] w-[186px]" : "-ml-[13px] h-[37px] w-[228px]"}`}
      />
    </Link>
  );
}
