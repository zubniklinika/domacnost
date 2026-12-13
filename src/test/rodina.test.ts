// @vitest-environment node
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { ensureBaseStructure } from '../db/seed';
import { sha256Hex } from '../lib/files';
import { categoryFor, importRodina, mapRecurrence, parseRodinaZip, previewRodina, RODINA_FORMAT, RodinaImportError } from '../lib/rodina';

const photo = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);

async function makeExport(tamper = false) {
  const sha = await sha256Hex(photo.buffer);
  const data = {
    format: RODINA_FORMAT, formatVersion: 1, exportedAt: '2026-12-01T10:00:00.000Z',
    includes: { inventory: true, household: true, assets: false, moneyHidden: false },
    floors: [{ id: 'f1', name: 'Přízemí', level: 0 }, { id: 'f2', name: 'Patro', level: 1 }],
    rooms: [{ id: 'r1', name: 'Technická místnost', floorId: 'f1' }, { id: 'r2', name: 'Koupelna', floorId: 'f1' }, { id: 'r3', name: 'Koupelna', floorId: 'f2' }],
    assets: [
      { id: 'a1', name: 'Tepelné čerpadlo Daikin', assetClass: 'HOME_TECH', limited: false, isInventory: true, isActive: true, manufacturer: 'Daikin', model: 'Altherma 3', purchaseDate: '2022-05-01', purchasePrice: 250000, value: 200000, replacementCost: 280000, condition: 'GOOD', roomId: 'r1', valuations: [{ date: '2024-01-01', value: 220000, source: 'odhad' }] },
      { id: 'a2', name: 'Pračka', assetClass: 'APPLIANCE', limited: false, isInventory: true, isActive: true, roomId: 'r3' },
      { id: 'a3', name: 'Auto', assetClass: 'VEHICLE', limited: true, isInventory: false, isActive: true },
    ],
    serviceRecords: [{ id: 's1', assetId: 'a1', date: '2025-10-10', description: 'Pravidelný servis a kontrola chladiva', cost: 3500, supplierId: 'sup1', nextServiceDate: '2026-10-10' }],
    suppliers: [{ id: 'sup1', name: 'Klima servis s.r.o.', phone: '+420 600 000 000' }],
    contracts: [],
    areas: [{ id: 'ar1', name: 'Dům', parentId: null, model: null, warrantyUntil: null, note: null, assetId: null, color: '#5856d6', icon: 'home' }, { id: 'ar2', name: 'Topení', parentId: 'ar1', model: null, warrantyUntil: null, note: null, assetId: null, color: '#ff3b30', icon: 'flame' }],
    tasks: [
      { id: 't1', title: 'Servis tepelného čerpadla', description: null, area: 'TECHNOLOGY', areaId: 'ar2', assetId: 'a1', assignee: null, dueDate: '2026-10-10', priority: 'HIGH', status: 'OPEN', recurrence: 'YEARLY', recurrenceStep: 1, estimatedCost: 3500, supplierId: 'sup1', fixedDates: [], seasonFrom: null, seasonTo: null, routine: false, checklists: [], lastDone: '2025-10-10', note: null, completions: [{ id: 'c1', date: '2025-10-10', cost: 3500, note: null, doneBy: 'Petr' }] },
      { id: 't2', title: 'Vyčistit filtr pračky', description: null, area: 'HOUSE', areaId: null, assetId: 'a2', assignee: null, dueDate: null, priority: 'NORMAL', status: 'OPEN', recurrence: 'MONTHLY', recurrenceStep: 3, estimatedCost: null, supplierId: null, fixedDates: ['10-15'], seasonFrom: 4, seasonTo: 10, routine: true, checklists: ['WINTER'], lastDone: null, note: null, completions: [] },
    ],
    files: [{ id: 'file1', name: 'cerpadlo.png', mime: 'image/png', size: photo.length, sha256: sha, kind: 'PHOTO', assetId: 'a1', serviceRecordId: null, date: '2025-10-10' }],
  };
  const zip = new JSZip();
  zip.file('export.json', JSON.stringify(data));
  zip.file('files/file1', tamper ? new Uint8Array([1, 2, 3]) : photo);
  return new Blob([await zip.generateAsync({ type: 'arraybuffer' })]);
}

const all = { mergeByName: true, includeTasks: true, includeServices: true, includeFiles: true };

describe('import z RODINY', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await ensureBaseStructure();
  });

  it('mapuje kategorie a opakování', () => {
    expect(categoryFor('Tepelné čerpadlo Daikin', 'HOME_TECH')).toBe('Vytápění a chlazení');
    expect(mapRecurrence('MONTHLY', 3)).toMatchObject({ frequency: 'custom', customInterval: 3, customUnit: 'months' });
    expect(mapRecurrence('YEARLY', 1).frequency).toBe('yearly');
  });

  it('odmítne zálohu a neplatný soubor', async () => {
    const z = new JSZip(); z.file('manifest.json', '{}');
    await expect(parseRodinaZip(new Blob([await z.generateAsync({ type: 'arraybuffer' })]))).rejects.toBeInstanceOf(RodinaImportError);
    await expect(parseRodinaZip(new Blob(['nejde o zip']))).rejects.toBeInstanceOf(RodinaImportError);
  });

  it('pozná poškozený soubor', async () => {
    const p = await parseRodinaZip(await makeExport(true));
    expect(p.checksumMismatch).toEqual(['cerpadlo.png']);
  });

  it('importuje, slučuje a opakovaný import nic nezdvojí', async () => {
    const p = await parseRodinaZip(await makeExport());
    expect(p.checksumMismatch).toEqual([]);
    const pv = await previewRodina(p);
    const ids = new Set(pv.assets.filter((a) => a.selectedByDefault).map((a) => a.asset.id));
    expect([...ids].sort()).toEqual(['a1', 'a2']);

    // existující položka se stejným jménem se má sloučit
    await db.items.add({ id: 'mine', name: 'Pračka', brand: 'Bosch', archived: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as never);

    const r = await importRodina(p, { selectedAssetIds: ids, ...all });
    expect(r).toMatchObject({ items: 1, merged: 1, tasks: 2, logs: 1, services: 1, contacts: 1, files: 1 });
    expect(await db.items.count()).toBe(2);
    const pracka = await db.items.get('mine');
    expect(pracka?.brand).toBe('Bosch');

    const tc = (await db.items.toArray()).find((i) => i.name.startsWith('Tepelné'))!;
    expect(tc.coverPhotoId).toBeTruthy();
    const vals = await db.valuations.where('itemId').equals(tc.id).toArray();
    expect(vals.some((v) => v.type === 'purchase' && v.value === 250000)).toBe(true);
    expect(vals.some((v) => v.type === 'replacement' && v.value === 280000)).toBe(true);
    const rooms = (await db.rooms.toArray()).map((x) => x.name);
    expect(rooms.filter((n) => n.startsWith('Koupelna')).length).toBeGreaterThanOrEqual(1);

    const areas = new Map((await db.areas.toArray()).map((a) => [a.id, a]));
    const tcTask = (await db.tasks.toArray()).find((t) => t.title === 'Servis tepelného čerpadla')!;
    expect(areas.get(tcTask.areaId!)?.name).toBe('Topení');
    expect(areas.get(areas.get(tcTask.areaId!)!.parentId!)?.name).toBe('Dům');
    const filtr = (await db.tasks.toArray()).find((t) => t.title === 'Vyčistit filtr pračky')!;
    expect(filtr.areaId).toBeTruthy(); // bez oblasti v RODINĚ → zařazeno automaticky
    // dodavatel úkolu → servisní firma, úkol se zobrazí v Servisu
    const firm = (await db.contacts.toArray())[0];
    expect(tcTask.contactId).toBe(firm.id);
    expect(tcTask.performer).toBe('firm');
    expect(firm.type).toBe('service');
    expect(filtr.performer).toBe('self');
    expect([filtr.checklists, filtr.seasonFrom, filtr.seasonTo, filtr.fixedDates]).toEqual([['winter'], 4, 10, ['10-15']]);
    expect(tcTask.checklists).toEqual([]);
    expect((await db.items.get(tcTask.itemId!))?.contactId).toBe(firm.id);

    const before = { items: await db.items.count(), tasks: await db.tasks.count(), files: await db.files.count(), vals: await db.valuations.count() };
    const pv2 = await previewRodina(p);
    expect(pv2.already).toBeGreaterThan(0);
    const r2 = await importRodina(p, { selectedAssetIds: ids, ...all });
    expect(r2.items + r2.tasks + r2.files).toBe(0);
    expect({ items: await db.items.count(), tasks: await db.tasks.count(), files: await db.files.count(), vals: await db.valuations.count() }).toEqual(before);
  });
});
