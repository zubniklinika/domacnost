import type { Frequency, IntervalUnit, MaintenanceTask } from '../db/types';
import { addDays, addMonths, diffDays, today } from './format';

type Plan = Pick<MaintenanceTask, 'frequency' | 'customInterval' | 'customUnit' | 'seasonFrom' | 'seasonTo' | 'fixedDates'>;

/** Vypočítá další termín z data provedení podle frekvence. Jednorázový úkol vrací undefined. */
export function computeNextDue(
  from: string,
  frequency: Frequency,
  customInterval?: number,
  customUnit?: IntervalUnit,
): string | undefined {
  switch (frequency) {
    case 'once': return undefined;
    case 'daily': return addDays(from, 1);
    case 'weekly': return addDays(from, 7);
    case 'monthly': return addMonths(from, 1);
    case 'quarterly': return addMonths(from, 3);
    case 'halfyearly': return addMonths(from, 6);
    case 'yearly': return addMonths(from, 12);
    case 'custom': {
      const n = Math.max(1, Math.round(customInterval ?? 1));
      switch (customUnit ?? 'days') {
        case 'days': return addDays(from, n);
        case 'weeks': return addDays(from, 7 * n);
        case 'months': return addMonths(from, n);
        case 'years': return addMonths(from, 12 * n);
      }
    }
  }
  return undefined;
}

export type DueBucket = 'overdue' | 'today' | 'week' | 'month' | 'later' | 'nodate' | 'done' | 'paused';

/** Konec aktuálního týdne (neděle) jako YYYY-MM-DD. */
export function endOfWeek(base = today()): string {
  const d = new Date(base + 'T00:00:00');
  const dow = (d.getDay() + 6) % 7; // pondělí = 0
  return addDays(base, 6 - dow);
}

export function endOfMonth(base = today()): string {
  const d = new Date(base + 'T00:00:00');
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return addDays(base, last.getDate() - d.getDate());
}

export function dueBucket(t: MaintenanceTask, ref = today()): DueBucket {
  if (t.status === 'done') return 'done';
  if (t.status === 'paused') return 'paused';
  if (!t.nextDue) return 'nodate';
  const d = diffDays(t.nextDue, ref);
  if (d < 0) return 'overdue';
  if (d === 0) return 'today';
  if (t.nextDue <= endOfWeek(ref)) return 'week';
  if (t.nextDue <= endOfMonth(ref)) return 'month';
  return 'later';
}

export const inSeason = (m: number, a: number, b: number) => (a <= b ? m >= a && m <= b : m >= a || m <= b);

/** Posune termín na 1. den nejbližšího měsíce v sezóně (termín v sezóně nechá být). */
export function seasonAdjust(s: string, from?: number | null, to?: number | null): string {
  if (!from || !to) return s;
  let y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
  if (inSeason(m, from, to)) return s;
  for (let i = 0; i < 13 && !inSeason(m, from, to); i++) { m++; if (m > 12) { m = 1; y++; } }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

/** Nejbližší pevný termín v roce po daném dni. */
export function nextFixed(dates: string[], after: string): string | undefined {
  const L = [...dates].filter((x) => /^\d{2}-\d{2}$/.test(x)).sort();
  const y = Number(after.slice(0, 4));
  for (const yy of [y, y + 1, y + 2]) for (const md of L) {
    const [mm, dd] = md.split('-').map(Number);
    if (!mm || !dd || dd > new Date(yy, mm, 0).getDate()) continue;
    const d = `${yy}-${md}`;
    if (d > after) return d;
  }
  return undefined;
}

/** Další termín úkolu po provedení – zohlední pevné termíny a sezónu. */
export function nextDueFor(t: Plan, from: string): string | undefined {
  if (t.fixedDates?.length) return nextFixed(t.fixedDates, from);
  const n = computeNextDue(from, t.frequency, t.customInterval, t.customUnit);
  return n && seasonAdjust(n, t.seasonFrom, t.seasonTo);
}
