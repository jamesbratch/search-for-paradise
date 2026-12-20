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

const toDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

/** "3 Nov – 8 Nov" */
export const formatDates = (start: string, end: string) =>
  `${dayMonth.format(toDate(start))} – ${dayMonth.format(toDate(end))}`;

/** "3 Nov – 24 Nov 2026" */
export const formatDatesWithYear = (start: string, end: string) =>
  `${dayMonth.format(toDate(start))} – ${dayMonthYear.format(toDate(end))}`;

/** "1 night", "4 nights" */
export const formatNights = (nights: number) =>
  `${nights} ${nights === 1 ? "night" : "nights"}`;
