import raw from "@/data/hero.json";

/** Made by scripts/build-hero.mjs: the widths of each crop in public/hero/. */
export type HeroPhoto = { alt: string; phone: number[]; wide: number[] };

const srcSet = (crop: "phone" | "wide", widths: number[]) => widths.map((w) => `/hero/${crop}-${w}.webp ${w}w`).join(", ");

/** The home page's opening: one headline over a photo of ours, across the whole width. */
export function HomeHero({ photo = raw as HeroPhoto | null }: { photo?: HeroPhoto | null }) {
  return (
    <section className={`relative isolate flex min-h-80 items-end overflow-hidden md:min-h-[30rem] ${photo ? "bg-dark" : "bg-brand"}`}>
      {photo ? (
        <>
          <picture>
            <source media="(min-width: 768px)" srcSet={srcSet("wide", photo.wide)} sizes="100vw" />
            {/* Ready in each size already, so there is nothing for next/image to do. */}
            <img
              src={`/hero/phone-${photo.phone[0]}.webp`}
              srcSet={srcSet("phone", photo.phone)}
              sizes="100vw"
              alt={photo.alt}
              fetchPriority="high"
              className="absolute inset-0 -z-20 size-full object-cover"
            />
          </picture>
          {/* Keeps white words readable on the brightest sand. */}
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-dark/85 via-dark/60 via-65% to-dark/10" />
        </>
      ) : (
        <p data-placeholder="" className="absolute top-4 right-4 left-4 rounded-lg border-2 border-dashed border-white px-3 py-2 text-sm font-semibold text-white md:left-auto">
          Photo placeholder: your own photo goes here
        </p>
      )}
      <div className="mx-auto w-full max-w-5xl px-4 pt-20 pb-14 text-white md:px-8 md:pb-28">
        <h1 className="max-w-3xl text-5xl leading-[1.05] font-extrabold tracking-tight text-balance text-white md:text-7xl">
          Plan your trip to paradise
        </h1>
        <p className="mt-3 max-w-xl text-base md:text-xl">
          Pick your places in Southeast Asia, set your dates, and see the whole route.
        </p>
      </div>
    </section>
  );
}
