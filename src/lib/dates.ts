// Date helpers. Weeks start on Monday (Europe).
export const DAY_MS = 86400000;

export function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function addMinutes(d: Date, n: number) {
  return new Date(d.getTime() + n * 60000);
}

export function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Local calendar date as YYYY-MM-DD (used for task due dates). */
export function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fromYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function startOfWeek(d: Date) {
  const x = startOfDay(d);
  return addDays(x, -((x.getDay() + 6) % 7));
}

export function weekDays(d: Date) {
  const s = startOfWeek(d);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

/** 6 rows × 7 days covering the month of `d`. */
export function monthGrid(d: Date) {
  const s = startOfWeek(new Date(d.getFullYear(), d.getMonth(), 1));
  return Array.from({ length: 42 }, (_, i) => addDays(s, i));
}

export function minutesIntoDay(d: Date) {
  return d.getHours() * 60 + d.getMinutes();
}

/** "today", "yesterday", "3 days ago", "2 weeks ago", "4 months ago" (calendar days, local). */
export function fmtAgo(d: Date, now = new Date()) {
  const days = Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  const [n, u] = days < 14 ? [days, 'day'] : days < 60 ? [Math.floor(days / 7), 'week'] : days < 730 ? [Math.floor(days / 30.44), 'month'] : [Math.floor(days / 365.25), 'year'];
  return `${n} ${u}s ago`;
}
export const fmtTime = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); // always 24 h, e.g. 09:30
export const fmtDay = (d: Date) => d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtShortDay = (d: Date) => d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtMonth = (d: Date) => d.toLocaleDateString([], { month: 'long', year: 'numeric' });
