// Calendar arithmetic on YYYY-MM-DD strings. No clocks or time zones except todayNepal.
const DAY = 86_400_000;

export const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY);
export const daysBetween = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / DAY);
export const yearOf = (d: string) => Number(d.slice(0, 4));

/** The same month and day in another year. 29 February becomes 28 February. */
export function inYear(d: string, year: number): string {
  const monthDay = d.slice(5) === '02-29' ? '02-28' : d.slice(5);
  return `${year}-${monthDay}`;
}

export function todayNepal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(now);
}
