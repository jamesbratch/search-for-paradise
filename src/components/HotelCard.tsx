import Image from "next/image";
import { formatNights, formatPrice, formatStayTotal, formatTime } from "@/lib/format";
import type { Hotel, HotelPrice } from "@/lib/types";

export function HotelCard({
  hotel,
  selected,
  price,
  nights,
  fallbackLink,
}: {
  hotel: Hotel;
  selected: boolean;
  /** Undefined while loading. */
  price: HotelPrice | undefined;
  /** Of the stay, for its rough total. */
  nights: number;
  /** Opens the hotel on Agoda when there is no live price. */
  fallbackLink: string;
}) {
  const live = price && !("unavailable" in price) ? price : null;

  return (
    <li
      data-hotel-id={hotel.agodaHotelId}
      aria-current={selected}
      className="flex w-80 shrink-0 snap-center gap-3 rounded-lg border border-line p-2 aria-current:border-brand aria-current:bg-pink-soft aria-current:ring-3 aria-current:ring-pink md:w-full"
    >
      <div className="relative w-24 shrink-0 overflow-hidden rounded bg-line">
        {hotel.photoUrl && (
          // Agoda already serves a small version, so there is nothing to optimise.
          <Image
            src={hotel.photoUrl}
            alt=""
            fill
            unoptimized
            className="object-cover"
          />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <h2 className="truncate font-semibold" title={hotel.name}>
          {hotel.name}
        </h2>
        <p className="truncate text-sm text-body">
          {hotel.starRating > 0 && (
            <>
              <span aria-hidden="true">★ {hotel.starRating}</span>
              <span className="sr-only">{hotel.starRating} stars</span>
              {" · "}
            </>
          )}
          {hotel.reviewScore !== null && (
            <span className="font-semibold text-heading">
              {hotel.reviewScore.toFixed(1)}
            </span>
          )}{" "}
          ({hotel.reviewCount.toLocaleString("en")} reviews)
        </p>

        <div className="flex min-h-15 flex-1 flex-col justify-center pb-1 text-xs text-body">
          {live ? (
            <>
              <p>
                <span className="text-base font-semibold text-heading">
                  {formatPrice(live.dailyRate, live.currency)}
                </span>
                {live.crossedOutRate !== null && (
                  <>
                    {" "}
                    <span className="sr-only">instead of </span>
                    <s>{formatPrice(live.crossedOutRate, live.currency)}</s>
                  </>
                )}
              </p>
              <p>
                per night
                {nights > 1 && (
                  <>
                    ,{" "}
                    <span className="font-semibold text-heading">{formatStayTotal(live.dailyRate, nights, live.currency)}</span> for{" "}
                    {formatNights(nights)}
                  </>
                )}
                , before taxes and fees
              </p>
              <p className="text-brand">
                Live · Agoda · updated {formatTime(live.fetchedAt)}
              </p>
            </>
          ) : (
            <p>
              {!price ? "Checking price…" : "failed" in price ? "Couldn’t get Agoda’s price just now" : "No live price for these dates"}
            </p>
          )}
        </div>

        <a
          href={live?.landingURL ?? fallbackLink}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className={`flex h-11 items-center justify-center rounded-lg text-sm font-semibold ${live ? "bg-brand text-white hover:bg-brand-dark" : "border border-brand text-brand hover:bg-brand-soft"}`}
        >
          {price && !live ? "Check price on Agoda" : "View on Agoda"}
          <span className="sr-only">: {hotel.name} (opens in a new tab)</span>
        </a>
      </div>
    </li>
  );
}
