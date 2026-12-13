import { describe, expect, it } from 'vitest';
import { addMonths } from '../lib/format';
import { computeNextDue, dueBucket, endOfWeek } from '../lib/schedule';
import type { MaintenanceTask } from '../db/types';

describe('výpočet dalšího termínu', () => {
  it('základní frekvence', () => {
    expect(computeNextDue('2026-01-15', 'daily')).toBe('2026-01-16');
    expect(computeNextDue('2026-01-15', 'weekly')).toBe('2026-01-22');
    expect(computeNextDue('2026-01-15', 'monthly')).toBe('2026-02-15');
    expect(computeNextDue('2026-01-15', 'quarterly')).toBe('2026-04-15');
    expect(computeNextDue('2026-01-15', 'halfyearly')).toBe('2026-07-15');
    expect(computeNextDue('2026-01-15', 'yearly')).toBe('2027-01-15');
    expect(computeNextDue('2026-01-15', 'once')).toBeUndefined();
  });
  it('vlastní interval', () => {
    expect(computeNextDue('2026-01-01', 'custom', 10, 'days')).toBe('2026-01-11');
    expect(computeNextDue('2026-01-01', 'custom', 2, 'weeks')).toBe('2026-01-15');
    expect(computeNextDue('2026-01-01', 'custom', 5, 'years')).toBe('2031-01-01');
  });
  it('konec měsíce se nepřelije do dalšího měsíce', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
  });
  it('zařazení do skupin podle termínu', () => {
    const base = { id: 'x', title: 't', frequency: 'weekly', status: 'active', createdAt: '', updatedAt: '' } as MaintenanceTask;
    expect(dueBucket({ ...base, nextDue: '2026-03-01' }, '2026-03-04')).toBe('overdue');
    expect(dueBucket({ ...base, nextDue: '2026-03-04' }, '2026-03-04')).toBe('today');
    expect(endOfWeek('2026-03-04')).toBe('2026-03-08');
    expect(dueBucket({ ...base, nextDue: '2026-03-07' }, '2026-03-04')).toBe('week');
    expect(dueBucket({ ...base, nextDue: '2026-03-20' }, '2026-03-04')).toBe('month');
    expect(dueBucket({ ...base, nextDue: '2026-05-01' }, '2026-03-04')).toBe('later');
    expect(dueBucket({ ...base }, '2026-03-04')).toBe('nodate');
    expect(dueBucket({ ...base, status: 'paused', nextDue: '2026-03-01' }, '2026-03-04')).toBe('paused');
  });
});
