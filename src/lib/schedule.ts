import type { Frequency, IntervalUnit, MaintenanceTask } from '../db/types';
import { addDays, addMonths, diffDays, today } from './format';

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
