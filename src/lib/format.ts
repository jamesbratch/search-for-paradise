import type { Currency } from "./types";


const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayMonthYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const weekdayDayMonth = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const toDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

/** "3 Nov – 8 Nov" */
export const formatDates = (start: string, end: string) =>
  `${dayMonth.format(toDate(start))} – ${dayMonth.format(toDate(end))}`;

/** "2–30 Jan", or "28 Jan – 24 Feb": for one line on a phone. */
export const formatDatesShort = (start: string, end: string) =>
  start.slice(0, 7) === end.slice(0, 7) ? `${toDate(start).getUTCDate()}–${dayMonth.format(toDate(end))}` : formatDates(start, end);

/** "3 Nov – 24 Nov 2026" */
export const formatDatesWithYear = (start: string, end: string) =>
  `${dayMonth.format(toDate(start))} – ${dayMonthYear.format(toDate(end))}`;

/** "Fri 5 Feb" */
export const formatTravelDay = (isoDate: string) => weekdayDayMonth.format(toDate(isoDate));

/** "Fri 5 Feb 2027" */
export const formatTravelDayWithYear = (isoDate: string) => `${formatTravelDay(isoDate)} ${isoDate.slice(0, 4)}`;

/** "1 night", "4 nights" */
export const formatNights = (nights: number) =>
  `${nights} ${nights === 1 ? "night" : "nights"}`;

/** "1 room, 3 adults": the only occupancy that Agoda prices are searched for. */
export const formatOccupancy = (adults: number) =>
  `1 room, ${adults} ${adults === 1 ? "adult" : "adults"}`;

/** "US$140.67": the symbol says which dollar, and the amount is not rounded. */
export const formatPrice = (amount: number, currency: Currency) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);

/** "about US$191": a nightly price over a whole stay, rounded so that it doesn't look exact. */
export const formatStayTotal = (perNight: number, nights: number, currency: Currency) =>
  `about ${new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(perNight * nights)}`;

/** "10:42" in the user's own timezone. */
export const formatTime = (isoDateTime: string) =>
  new Date(isoDateTime).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
