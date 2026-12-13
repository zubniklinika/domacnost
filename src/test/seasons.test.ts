// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import type { MaintenanceTask } from '../db/types';
import { completeTask } from '../lib/repo';
import { nextDueFor, nextFixed, seasonAdjust } from '../lib/schedule';
import { doneForSeason, initSeasons, parseSeasonNotes, seasonWindow, suggestChecklists } from '../lib/seasons';

const ts = '2026-01-01T00:00:00.000Z';
const task = (id: string, o: Partial<MaintenanceTask>): MaintenanceTask => ({ id, title: id, frequency: 'yearly', status: 'active', createdAt: ts, updatedAt: ts, ...o });
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe('sezóny – zazimování a jarní zprovoznění', () => {
  it('navrhne checklist podle názvu', () => {
    expect(suggestChecklists({ title: 'Zazimování bazénu' })).toEqual(['winter']);
    expect(suggestChecklists({ title: 'Vypustit vodu ze závlahy' })).toEqual(['winter']);
    expect(suggestChecklists({ title: 'Jarní zprovoznění závlahy' })).toEqual(['spring']);
    expect(suggestChecklists({ title: 'Odzimování zahradní vody' })).toEqual(['spring']);
    expect(suggestChecklists({ title: 'Vertikutace trávníku' })).toEqual(['spring']);
    expect(suggestChecklists({ title: 'Výměna filtrů rekuperace' })).toEqual([]);
    expect(suggestChecklists({ title: 'Údržba vody ve vířivce' })).toEqual([]);
  });

  it('termíny respektují sezónu a pevné termíny', () => {
    expect(seasonAdjust('2026-12-10', 4, 10)).toBe('2027-04-01');
    expect(seasonAdjust('2026-06-10', 4, 10)).toBe('2026-06-10');
    expect(seasonAdjust('2026-06-10', 11, 2)).toBe('2026-11-01'); // přes Nový rok
    expect(nextFixed(['10-01', '04-01'], '2026-04-01')).toBe('2026-10-01');
    expect(nextFixed(['10-01', '04-01'], '2026-10-05')).toBe('2027-04-01');
    expect(nextDueFor({ frequency: 'weekly', seasonFrom: 4, seasonTo: 10 }, '2026-10-28')).toBe('2027-04-01');
    expect(nextDueFor({ frequency: 'monthly', fixedDates: ['03-15'] }, '2026-03-20')).toBe('2027-03-15');
    expect(nextDueFor({ frequency: 'yearly' }, '2026-03-20')).toBe('2027-03-20');
  });

  it('okno sezóny a hotovo pro sezónu', () => {
    const w = seasonWindow('winter', '2026-08-20');
    expect([w.start, w.end, w.active, w.running]).toEqual(['2026-09-01', '2026-12-31', true, false]);
    expect(seasonWindow('spring', '2026-12-13').start).toBe('2027-03-01');
    expect(doneForSeason({ nextDue: '2027-10-01', status: 'active' }, w.end)).toBe(true);
    expect(doneForSeason({ nextDue: '2026-10-01', status: 'active' }, w.end)).toBe(false);
  });

  it('převezme údaje z poznámky staršího importu a nic nepřepíše', async () => {
    expect(parseSeasonNotes('Priorita: vysoká\nSezónní checklist: zazimování, jarní zprovoznění\nSezóna: duben – říjen\nPevné termíny v roce: 1. 4., 1. 10.'))
      .toEqual({ checklists: ['winter', 'spring'], seasonFrom: 4, seasonTo: 10, fixedDates: ['04-01', '10-01'] });
    await db.tasks.bulkAdd([
      task('a', { title: 'Úklid', notes: 'Sezónní checklist: zazimování\nSezóna: duben – říjen' }),
      task('b', { title: 'Zazimování bazénu' }),
      task('c', { title: 'Zazimování ručně vypnuto', checklists: [], seasonFrom: null, fixedDates: [] }),
    ]);
    await initSeasons(); await initSeasons();
    const a = await db.tasks.get('a'), b = await db.tasks.get('b'), c = await db.tasks.get('c');
    expect([a?.checklists, a?.checklistAuto, a?.seasonFrom, a?.seasonTo]).toEqual([['winter'], false, 4, 10]);
    expect([b?.checklists, b?.checklistAuto]).toEqual([['winter'], true]);
    expect(c?.checklists).toEqual([]);
  });

  it('dokončení úkolu s pevnými termíny', async () => {
    await db.tasks.add(task('f', { title: 'Zazimování', fixedDates: ['10-15'], nextDue: '2026-10-15' }));
    const { nextDue } = await completeTask('f', { date: '2026-10-20', activity: 'Zazimování' });
    expect(nextDue).toBe('2027-10-15');
  });
});
