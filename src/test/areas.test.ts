// @vitest-environment node
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, DomacnostDB } from '../db/db';
import type { MaintenanceTask } from '../db/types';
import { archiveArea, areaPath, autoAssignAreas, initAreas, suggestAreaPath } from '../lib/areas';

const ts = '2026-01-01T00:00:00.000Z';
const task = (id: string, o: Partial<MaintenanceTask>): MaintenanceTask => ({ id, title: id, frequency: 'yearly', status: 'active', createdAt: ts, updatedAt: ts, ...o });

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe('oblasti údržby', () => {
  it('navrhuje oblast podle textu, zařízení a cesty z RODINY', () => {
    expect(suggestAreaPath({ title: 'Výměna vody ve vířivce' })).toEqual(['Wellness', 'Vířivka']);
    expect(suggestAreaPath({ title: 'Kontrola kamen v sauně' })).toEqual(['Wellness', 'Sauna']);
    expect(suggestAreaPath({ title: 'Servis tepelného čerpadla' })).toEqual(['Dům', 'Tepelné čerpadlo']);
    expect(suggestAreaPath({ title: 'Výměna filtrů rekuperace' })).toEqual(['Dům', 'Rekuperace']);
    expect(suggestAreaPath({ title: 'Zazimovat zahradní vodu' })).toEqual(['Zahrada']);
    expect(suggestAreaPath({ title: 'Sekání trávníku' })).toEqual(['Zahrada', 'Trávník']);
    expect(suggestAreaPath({ title: 'Údržba', area: 'Wellness › Bazén' })).toEqual(['Wellness', 'Bazén']);
    expect(suggestAreaPath({ title: 'Kontrola' }, { name: 'Vířivka', note: 'Oblast: Wellness' })).toEqual(['Wellness', 'Vířivka']);
    expect(suggestAreaPath({ title: 'Úklid garáže' })).toEqual(['Dům']);
  });

  it('zařadí jen nezařazené úkoly a výchozí oblasti vytvoří jen jednou', async () => {
    await db.tasks.bulkAdd([task('a', { title: 'Výměna vody ve vířivce' }), task('b', { title: 'Sekání trávníku' }), task('c', { title: 'Ruční', areaId: null })]);
    await initAreas();
    await initAreas();
    const areas = new Map((await db.areas.toArray()).map((a) => [a.id, a]));
    expect(areaPath((await db.tasks.get('a'))!.areaId, areas)).toBe('Wellness › Vířivka');
    expect(areaPath((await db.tasks.get('b'))!.areaId, areas)).toBe('Zahrada › Trávník');
    expect((await db.tasks.get('c'))!.areaId).toBeNull();
    expect([...areas.values()].filter((a) => a.name === 'Wellness')).toHaveLength(1);
    expect([...areas.values()].map((a) => a.name)).toContain('Sauna');
    expect(await autoAssignAreas()).toBe(0);
  });

  it('odstranění oblasti přesune úkoly do nadřazené, nic nesmaže', async () => {
    await db.tasks.add(task('a', { title: 'Výměna vody ve vířivce' }));
    await initAreas();
    const vir = (await db.areas.toArray()).find((a) => a.name === 'Vířivka')!;
    await archiveArea(vir.id);
    const t = (await db.tasks.get('a'))!;
    expect(t.areaId).toBe(vir.parentId);
    expect(await db.tasks.count()).toBe(1);
  });

  it('migrace 2 → 3 zachová úkoly', async () => {
    const name = 'migrace-3';
    const old = new Dexie(name);
    old.version(2).stores({ tasks: 'id, itemId, roomId, categoryId, nextDue, status, archived, assignee', buyerLists: 'id, archived, updatedAt' });
    await old.open(); await old.table('tasks').add(task('x', { title: 'Stará údržba' })); old.close();
    const neu = new DomacnostDB(name); await neu.open();
    expect(neu.verno).toBeGreaterThanOrEqual(3);
    expect((await neu.tasks.get('x'))?.title).toBe('Stará údržba');
    expect(await neu.areas.count()).toBe(0);
    neu.close();
  });
});
