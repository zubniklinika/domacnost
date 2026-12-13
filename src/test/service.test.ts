// @vitest-environment node
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, DomacnostDB } from '../db/db';
import type { Contact, MaintenanceArea, MaintenanceTask } from '../db/types';
import { initAreas } from '../lib/areas';
import { completeTask, hardDeleteContact, saveService } from '../lib/repo';
import { effectiveContact, initServiceLinks, relatedDocs, suggestPerformer } from '../lib/service';

const ts = '2026-01-01T00:00:00.000Z';
const task = (id: string, o: Partial<MaintenanceTask>): MaintenanceTask => ({ id, title: id, frequency: 'yearly', status: 'active', createdAt: ts, updatedAt: ts, ...o });
const contact = (id: string, o: Partial<Contact> = {}): Contact => ({ id, name: id, createdAt: ts, updatedAt: ts, archived: 0, ...o });
const area = (id: string, o: Partial<MaintenanceArea> = {}): MaintenanceArea => ({ id, name: id, color: '#000', icon: 'wrench', order: 0, createdAt: ts, updatedAt: ts, archived: 0, ...o });

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe('údržba × servis × kontakty', () => {
  it('rozpozná úkoly pro servisní firmu', () => {
    expect(suggestPerformer({ title: 'Servis tepelného čerpadla' })).toBe('firm');
    expect(suggestPerformer({ title: 'Pravidelný servis rekuperace' })).toBe('firm');
    expect(suggestPerformer({ title: 'Revize elektroinstalace' })).toBe('firm');
    expect(suggestPerformer({ title: 'Kominík – kontrola spalinové cesty' })).toBe('firm');
    expect(suggestPerformer({ title: 'Výměna filtrů rekuperace' })).toBe('self');
    expect(suggestPerformer({ title: 'Sekání trávníku' })).toBe('self');
    expect(suggestPerformer({ title: 'Cokoliv', contactId: 'c1' })).toBe('firm');
  });

  it('firma se dědí úkol → zařízení → podoblast → oblast', () => {
    const areas = new Map([['dum', area('dum', { contactId: 'cA' })], ['tc', area('tc', { parentId: 'dum' })]]);
    const contacts = new Map(['cT', 'cI', 'cA'].map((c) => [c, contact(c)]));
    expect(effectiveContact({ areaId: 'tc', contactId: 'cT' }, { contactId: 'cI' }, areas, contacts)?.contact.id).toBe('cT');
    expect(effectiveContact({ areaId: 'tc' }, { contactId: 'cI' }, areas, contacts)?.source).toBe('zařízení');
    expect(effectiveContact({ areaId: 'tc' }, null, areas, contacts)?.contact.id).toBe('cA');
    contacts.set('cA', contact('cA', { archived: 1 }));
    expect(effectiveContact({ areaId: 'tc' }, null, areas, contacts)).toBeNull();
  });

  it('doplní jen prázdná pole a nic nepřepíše', async () => {
    await db.contacts.bulkAdd([contact('c1'), contact('c2')]);
    await db.items.bulkAdd([
      { id: 'i1', name: 'TČ', createdAt: ts, updatedAt: ts, archived: 0 },
      { id: 'i2', name: 'Rekuperace', contactId: 'c2', createdAt: ts, updatedAt: ts, archived: 0 },
    ] as never);
    await db.services.bulkAdd([
      { id: 's1', date: '2025-05-01', itemId: 'i1', type: 'inspection', contactId: 'c1', createdAt: ts, updatedAt: ts, archived: 0 },
      { id: 's2', date: '2025-06-01', itemId: 'i2', type: 'inspection', contactId: 'c1', createdAt: ts, updatedAt: ts, archived: 0 },
    ]);
    await db.areas.add(area('a1'));
    await db.tasks.bulkAdd([
      task('t1', { title: 'Servis TČ', areaId: 'a1', contactId: 'c1' }),
      task('t2', { title: 'Výměna filtrů', areaId: 'a1' }),
      task('t3', { title: 'Servis ručně', performer: 'self' }),
    ]);
    await initServiceLinks(); await initServiceLinks();
    expect((await db.items.get('i1'))?.contactId).toBe('c1');
    expect((await db.items.get('i2'))?.contactId).toBe('c2');
    expect((await db.tasks.get('t1'))?.performer).toBe('firm');
    expect((await db.tasks.get('t2'))?.performer).toBe('self');
    expect((await db.tasks.get('t3'))?.performer).toBe('self');
    expect((await db.areas.get('a1'))?.contactId).toBe('c1');
  });

  it('servisní zásah z dokončeného úkolu a smazání kontaktu uvolní vazby', async () => {
    await db.contacts.add(contact('c1'));
    await db.tasks.add(task('t1', { title: 'Servis rekuperace', performer: 'firm', contactId: 'c1', lastDone: '2025-01-01', nextDue: '2026-01-01' }));
    const { nextDue } = await completeTask('t1', { date: '2026-01-05', activity: 'Servis rekuperace', cost: 2500 });
    const sid = await saveService({ date: '2026-01-05', type: 'inspection', contactId: 'c1', taskId: 't1', cost: 2500, nextServiceDate: nextDue });
    expect(nextDue).toBe('2027-01-05');
    expect((await db.services.get(sid))?.taskId).toBe('t1');
    await hardDeleteContact('c1');
    expect((await db.tasks.get('t1'))?.contactId).toBeNull();
    expect((await db.services.get(sid))?.contactId).toBeNull();
  });

  it('návody ze zařízení i z oblasti a nadřazené oblasti', async () => {
    await db.areas.bulkAdd([area('dum'), area('tc', { parentId: 'dum', name: 'Tepelné čerpadlo' })]);
    const doc = (id: string, o: object) => ({ id, name: id, category: 'manual', fileId: null, mime: 'application/pdf', size: 1, date: ts, createdAt: ts, updatedAt: ts, archived: 0, ...o });
    await db.documents.bulkAdd([doc('m1', { itemId: 'i1' }), doc('m2', { areaId: 'tc' }), doc('m3', { areaId: 'dum', category: 'project' }), doc('p', { areaId: 'tc', category: 'photo' })] as never);
    const d = await relatedDocs({ itemId: 'i1', areaId: 'tc' });
    expect(d.map((x) => x.id).sort()).toEqual(['m1', 'm2', 'm3']);
  });

  it('migrace 3 → 4 zachová data a boot doplní kdo provádí', async () => {
    const name = 'mig34';
    await Dexie.delete(name);
    const old = new Dexie(name);
    old.version(3).stores({ tasks: 'id, itemId, roomId, categoryId, areaId, nextDue, status, archived, assignee' });
    await old.open(); await old.table('tasks').add(task('x', { title: 'Revize kotle' })); old.close();
    const neu = new DomacnostDB(name); await neu.open();
    expect(neu.verno).toBe(4);
    expect((await neu.tasks.get('x'))?.title).toBe('Revize kotle');
    neu.close();
    await db.tasks.add(task('y', { title: 'Revize kotle' }));
    await initAreas();
    expect((await db.tasks.get('y'))?.performer).toBe('firm');
    expect((await db.tasks.get('y'))?.performerAuto).toBe(true);
  });
});

describe('rozdělení servisu do oblastí', () => {
  it('oblast zásahu z úkolu, ze zařízení nebo podle názvu', async () => {
    const { serviceAreaId } = await import('../lib/service');
    const areas = [area('dum', { name: 'Dům' }), area('tc', { name: 'Tepelné čerpadlo', parentId: 'dum' }), area('rek', { name: 'Rekuperace', parentId: 'dum' }), area('wel', { name: 'Wellness' }), area('saun', { name: 'Sauna', parentId: 'wel' })];
    const tasks = [task('t1', { areaId: 'tc', itemId: 'i1', performer: 'firm' }), task('t2', { areaId: 'rek', itemId: 'i2' })];
    const items = new Map([['i3', { id: 'i3', name: 'Sauna Harvia' } as never]]);
    expect(serviceAreaId({ taskId: 't2' }, tasks, items, areas)).toBe('rek');
    expect(serviceAreaId({ itemId: 'i1' }, tasks, items, areas)).toBe('tc');
    expect(serviceAreaId({ itemId: 'i3' }, tasks, items, areas)).toBe('saun');
    expect(serviceAreaId({ repair: 'Výměna ventilátoru rekuperace' }, tasks, items, areas)).toBe('rek');
    expect(serviceAreaId({}, tasks, items, areas)).toBeNull();
  });
});
