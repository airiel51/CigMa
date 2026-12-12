// Local-timezone calendar date helpers.
// Prevents UTC midnight drift (e.g. MYT UTC+8 logging to yesterday between 00:00 and 07:59).

export function toLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseLocalDateKey(dateKey: string): Date {
  const clean = dateKey.slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function isoToLocalDateKey(isoOrDateKey: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDateKey)) return isoOrDateKey;
  const parsed = new Date(isoOrDateKey);
  if (Number.isNaN(parsed.getTime())) return toLocalDateKey();
  return toLocalDateKey(parsed);
}

export function addLocalDays(dateKey: string, deltaDays: number): string {
  const dt = parseLocalDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateKey(dt);
}

export function diffLocalDays(fromDateKey: string, toDateKey: string): number {
  const a = parseLocalDateKey(fromDateKey);
  const b = parseLocalDateKey(toDateKey);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function formatShortLocalDate(dateKey: string): string {
  const dt = parseLocalDateKey(dateKey);
  return dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatMonthYear(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric'
  });
}

export function getEndOfDayCountdown(now: Date = new Date()): {
  hours: number;
  minutes: number;
  seconds: number;
  leftSeconds: number;
  progressPct: number;
} {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const leftSeconds = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(leftSeconds / 3600);
  const minutes = Math.floor((leftSeconds % 3600) / 60);
  const seconds = leftSeconds % 60;
  const progressPct = Math.min(100, Math.max(0, Math.round(((86400 - leftSeconds) / 86400) * 100)));
  return { hours, minutes, seconds, leftSeconds, progressPct };
}
