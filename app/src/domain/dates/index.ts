/**
 * Date arithmetic on ISO YYYY-MM-DD strings as UTC calendar dates (ADR-001 §3.5).
 * No time zones, no system clock, no library.
 */

const MS_PER_DAY = 86_400_000;

function parse(d: string): { y: number; m: number; day: number } {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, day };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based; day 0 of next month
}

/** Whole days from a to b (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.day) - Date.UTC(pa.y, pa.m - 1, pa.day)) / MS_PER_DAY);
}

/** Adds n calendar months, keeping the day of month but clamping to the end of the target month. */
export function addMonths(d: string, n: number): string {
  const { y, m, day } = parse(d);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return `${pad(ny, 4)}-${pad(nm, 2)}-${pad(Math.min(day, daysInMonth(ny, nm)), 2)}`;
}

/** Whole months m with addMonths(from, m) <= to, plus the days from that date to `to`. */
export function monthsBetween(from: string, to: string): { months: number; extraDays: number } {
  const f = parse(from);
  const t = parse(to);
  let months = Math.max(0, (t.y - f.y) * 12 + (t.m - f.m));
  while (months > 0 && addMonths(from, months) > to) months--;
  return { months, extraDays: daysBetween(addMonths(from, months), to) };
}

export function formatMonthsPl({ months, extraDays }: { months: number; extraDays: number }): string {
  if (extraDays === 0) return `${months} mies.`;
  return `${months} mies. i ${extraDays} ${extraDays === 1 ? 'dzień' : 'dni'}`;
}
