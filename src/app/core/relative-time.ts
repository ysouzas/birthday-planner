const SECOND_MS = 1_000;
const MINUTE_S = 60;
const HOUR_S = 60 * MINUTE_S;
const DAY_S = 24 * HOUR_S;
const MONTH_S = 30 * DAY_S;
const YEAR_S = 365 * DAY_S;

/** Largest unit first: the first one the gap reaches is the one shown ("3 hours ago", not "180 minutes ago"). */
const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ['year', YEAR_S],
  ['month', MONTH_S],
  ['day', DAY_S],
  ['hour', HOUR_S],
  ['minute', MINUTE_S],
];

/**
 * How long ago (or from now) `at` is, in the device language: "agora", "há 2 minutos", "ontem" / "now", "2 minutes
 * ago", "yesterday". Under a minute is "now": seconds would only flicker between polls. An unreadable date gives ''.
 */
export function relativeTime(at: string, now: number, locale: string): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) {
    return '';
  }
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const seconds = (time - now) / SECOND_MS;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      return format.format(Math.round(seconds / size), unit);
    }
  }
  return format.format(0, 'second');
}
