// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { ensureBaseStructure, seedHouseDevices, DEFAULT_ROOMS, DEFAULT_CATEGORIES } from '../db/seed';
import { addValuation, completeTask, deleteRoom, duplicateItem, saveItem, saveTask, setArchived } from '../lib/repo';
import { createBackup, parseBackup, restoreBackup, BackupError } from '../lib/backup';
import { WrongPasswordError } from '../lib/crypto';
import { checkIntegrity } from '../lib/storage';
import { valueTimeline } from '../lib/stats';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('výchozí struktura', () => {
  it('vytvoří místnosti a kategorie jen jednou', async () => {
    await ensureBaseStructure();
    await ensureBaseStructure();
    expect(await db.rooms.count()).toBe(DEFAULT_ROOMS.length);
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length);
  });
  it('předvyplnění zařízení bez cen a výrobních čísel, opakovaně bez duplicit', async () => {
    const r1 = await seedHouseDevices();
    const r2 = await seedHouseDevices();
    expect(r1.items).toBeGreaterThan(15);
    expect(r2.items).toBe(0);
    const items = await db.items.toArray();
    expect(items.every((i) => i.purchasePrice == null && !i.serialNumber && !i.purchaseDate)).toBe(true);
    const spa = items.find((i) => i.name.includes('HANSCRAFT'))!;
    expect(spa.customFields).toContainEqual({ key: 'Objem', value: '1 000 l' });
    expect(items.filter((i) => i.model === 'Lossnay')).toHaveLength(3);
    const tasks = await db.tasks.toArray();
    expect(tasks.every((t) => !t.nextDue)).toBe(true);
  });
});

describe('inventář a oceňování', () => {
  it('změny hodnot se zapisují do historie ocenění', async () => {
    const id = await saveItem({ name: 'TV', purchasePrice: 30000, purchaseDate: '2024-05-01', marketValue: 20000 });
    let vals = await db.valuations.where('itemId').equals(id).toArray();
    expect(vals.map((v) => v.type).sort()).toEqual(['market', 'purchase']);
    const item = (await db.items.get(id))!;
    await saveItem({ ...item, marketValue: 15000 }, 'Odhad');
    vals = await db.valuations.where('itemId').equals(id).toArray();
    expect(vals).toHaveLength(3);
    expect(vals.find((v) => v.value === 15000)?.note).toBe('Odhad');
  });
  it('nové ocenění aktualizuje aktuální hodnotu jen pokud je nejnovější', async () => {
    const id = await saveItem({ name: 'Sekačka', marketValue: 10000, lastValuationDate: '2026-01-01' });
    await addValuation({ itemId: id, type: 'market', value: 9000, date: '2026-06-01' });
    expect((await db.items.get(id))!.marketValue).toBe(9000);
    await addValuation({ itemId: id, type: 'market', value: 12000, date: '2025-01-01' });
    expect((await db.items.get(id))!.marketValue).toBe(9000);
    expect((await db.items.get(id))!.lastValuationDate).toBe('2026-06-01');
  });
  it('duplikace a archivace', async () => {
    const id = await saveItem({ name: 'Lampa', serialNumber: 'SN1' });
    const copy = (await db.items.get(await duplicateItem(id)))!;
    expect(copy.name).toBe('Lampa (kopie)');
    expect(copy.serialNumber).toBeUndefined();
    await setArchived('items', id, true);
    expect((await db.items.get(id))!.archived).toBe(1);
  });
  it('smazání místnosti přesune položky', async () => {
    await ensureBaseStructure();
    const [a, b] = await db.rooms.limit(2).toArray();
    const id = await saveItem({ name: 'Křeslo', roomId: a.id });
    await deleteRoom(a.id, b.id);
    expect((await db.items.get(id))!.roomId).toBe(b.id);
    expect(await db.rooms.get(a.id)).toBeUndefined();
  });
  it('vývoj hodnoty inventáře', () => {
    const v = (itemId: string, type: 'market' | 'purchase', value: number, date: string) => ({ id: Math.random() + '', itemId, type, value, date, createdAt: date });
    const tl = valueTimeline([v('a', 'purchase', 100, '2026-01-10'), v('a', 'market', 90, '2026-01-10'), v('b', 'market', 50, '2026-03-02'), v('a', 'market', 80, '2026-03-05')], new Set(['a', 'b']), new Date(2026, 3, 1));
    expect(tl.map((p) => p.month)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(tl[1].market).toBe(90);
    expect(tl[2].market).toBe(130);
    expect(tl[3].purchase).toBe(100);
  });
});

describe('údržba', () => {
  it('po dokončení zapíše historii a vypočte další termín', async () => {
    const id = await saveTask({ title: 'Filtry', frequency: 'quarterly', status: 'active', nextDue: '2026-01-01' });
    const r = await completeTask(id, { date: '2026-01-05', activity: 'Výměna', cost: 1200, person: 'Petr' });
    expect(r.nextDue).toBe('2026-04-05');
    const t = (await db.tasks.get(id))!;
    expect(t.lastDone).toBe('2026-01-05');
    expect(t.actualCost).toBe(1200);
    await completeTask(id, { date: '2026-04-02', activity: 'Výměna', nextDueOverride: '2026-06-01' });
    expect((await db.tasks.get(id))!.nextDue).toBe('2026-06-01');
    expect(await db.taskLogs.where('taskId').equals(id).count()).toBe(2);
  });
  it('jednorázový úkol se po provedení uzavře', async () => {
    const id = await saveTask({ title: 'Oprava', frequency: 'once', status: 'active' });
    await completeTask(id, { date: '2026-02-01', activity: 'Hotovo' });
    expect((await db.tasks.get(id))!.status).toBe('done');
  });
});

describe('zálohování', () => {
  async function fill() {
    await ensureBaseStructure();
    const id = await saveItem({ name: 'Bazénové čerpadlo', purchasePrice: 25000 });
    const blob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'application/pdf' });
    await db.files.add({ id: 'f1', blob, name: 'faktura.pdf', mime: 'application/pdf', size: 5, createdAt: '' });
    await db.documents.add({ id: 'd1', name: 'Faktura', category: 'invoice', fileId: 'f1', mime: 'application/pdf', size: 5, itemId: id, createdAt: '', updatedAt: '', archived: 0 });
    return id;
  }

  it('export → import obnoví všechna data a soubory', async () => {
    const id = await fill();
    const { blob, manifest } = await createBackup();
    expect(manifest.counts.items).toBe(1);
    expect(manifest.fileCount).toBe(1);
    expect(Object.keys(manifest.checksums!)).toContain('files/f1');

    await Promise.all(db.tables.map((t) => t.clear()));
    const parsed = await parseBackup(blob);
    expect(parsed.integrity.failed).toEqual([]);
    expect(parsed.integrity.missing).toEqual([]);
    await restoreBackup(parsed);
    expect((await db.items.get(id))!.name).toBe('Bazénové čerpadlo');
    const f = (await db.files.get('f1'))!;
    expect(new Uint8Array(await f.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    expect(await checkIntegrity()).toEqual([]);
  });

  it('šifrovaná záloha vyžaduje správné heslo', async () => {
    await fill();
    const { blob, manifest } = await createBackup('tajne-heslo-123');
    expect(manifest.encrypted).toBe(true);
    await expect(parseBackup(blob)).rejects.toBeInstanceOf(BackupError);
    await expect(parseBackup(blob, 'spatne-heslo')).rejects.toBeInstanceOf(WrongPasswordError);
    const parsed = await parseBackup(blob, 'tajne-heslo-123');
    expect(parsed.data.items).toHaveLength(1);
    expect(parsed.integrity.failed).toEqual([]);
  });

  it('odhalí poškozený soubor v záloze', async () => {
    await fill();
    const { blob } = await createBackup();
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    zip.file('files/f1', new Uint8Array([9, 9, 9]));
    const tampered = await zip.generateAsync({ type: 'blob' });
    const parsed = await parseBackup(tampered);
    expect(parsed.integrity.failed).toContain('files/f1');
  });

  it('odmítne zálohu z novějšího schématu', async () => {
    await fill();
    const { blob } = await createBackup();
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const m = JSON.parse(await zip.file('manifest.json')!.async('string'));
    m.schemaVersion = 99;
    zip.file('manifest.json', JSON.stringify(m));
    await expect(parseBackup(await zip.generateAsync({ type: 'blob' }))).rejects.toThrow(/schéma/);
  });

  it('odmítne cizí ZIP', async () => {
    const JSZip = (await import('jszip')).default;
    const z = new JSZip(); z.file('a.txt', 'x');
    await expect(parseBackup(await z.generateAsync({ type: 'blob' }))).rejects.toThrow(/manifest/);
  });
});
