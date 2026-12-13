// @vitest-environment node
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, DomacnostDB } from '../db/db';
import type { Item } from '../db/types';
import { addToBuyerList, createBuyerList, lineTotals, refreshBuyerList, removeBuyerLine, resolveScope } from '../lib/buyer';
import { createBackup, parseBackup, restoreBackup } from '../lib/backup';

const ts = '2026-01-01T00:00:00.000Z';
const item = (id: string, o: Partial<Item>): Item => ({ id, name: id, createdAt: ts, updatedAt: ts, ...o });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.rooms.bulkAdd([
    { id: 'obyvak', name: 'Obývák', createdAt: ts, updatedAt: ts } as never,
    { id: 'kuchyn', name: 'Kuchyň', createdAt: ts, updatedAt: ts } as never,
    { id: 'spiz', name: 'Spíž', parentId: 'kuchyn', createdAt: ts, updatedAt: ts } as never,
  ]);
  await db.categories.bulkAdd([
    { id: 'spot', name: 'Spotřebiče', createdAt: ts, updatedAt: ts } as never,
    { id: 'chlad', name: 'Chlazení', parentId: 'spot', createdAt: ts, updatedAt: ts } as never,
  ]);
  await db.items.bulkAdd([
    item('tv', { roomId: 'obyvak', marketValue: 10000, purchasePrice: 20000 }),
    item('sedacka', { roomId: 'obyvak', marketValue: 5000 }),
    item('linka', { roomId: 'kuchyn', marketValue: 50000, replacementValue: 120000 }),
    item('lednice', { roomId: 'spiz', categoryId: 'spot', subcategoryId: 'chlad', marketValue: 8000 }),
    item('pracka', { categoryId: 'spot', marketValue: 6000 }),
    item('stara', { roomId: 'kuchyn', marketValue: 1, archived: 1 }),
  ]);
});

describe('soupis pro kupce', () => {
  it('celá místnost zahrne podřízené prostory, kategorie podkategorie, archivované ne', async () => {
    const [items, rooms] = [await db.items.toArray(), await db.rooms.toArray()];
    expect(resolveScope({ itemIds: [], roomIds: ['kuchyn'], categoryIds: [] }, items, rooms).map((i) => i.id).sort()).toEqual(['lednice', 'linka']);
    expect(resolveScope({ itemIds: [], roomIds: [], categoryIds: ['chlad'] }, items, rooms).map((i) => i.id)).toEqual(['lednice']);
    expect(resolveScope({ itemIds: ['tv'], roomIds: [], categoryIds: ['spot'] }, items, rooms).map((i) => i.id).sort()).toEqual(['lednice', 'pracka', 'tv']);
  });

  it('vytvoří, doplní, odebere a aktualizuje bez zásahu do inventáře', async () => {
    const id = await createBuyerList({ name: 'Prodej domu', askingPrice: 50000, scope: { itemIds: ['tv'], roomIds: ['kuchyn'], categoryIds: [] } });
    let l = (await db.buyerLists.get(id))!;
    expect(lineTotals(l.lines)).toMatchObject({ count: 3, market: 68000, purchase: 20000, replacement: 120000 });
    expect(l.lines.find((x) => x.itemId === 'lednice')?.room).toBe('Kuchyň › Spíž');

    expect(await addToBuyerList(id, { itemIds: ['sedacka', 'tv'], roomIds: [], categoryIds: [] })).toBe(1);
    await removeBuyerLine(id, 'linka');
    l = (await db.buyerLists.get(id))!;
    expect(l.lines.map((x) => x.itemId).sort()).toEqual(['lednice', 'sedacka', 'tv']);

    // změna ceny v inventáři se do soupisu nepromítne, dokud uživatel neaktualizuje
    await db.items.update('tv', { marketValue: 9000 });
    await db.items.add(item('mikrovlnka', { roomId: 'kuchyn', marketValue: 2000 }));
    expect((await db.buyerLists.get(id))!.lines.find((x) => x.itemId === 'tv')?.marketValue).toBe(10000);
    await refreshBuyerList(id);
    l = (await db.buyerLists.get(id))!;
    expect(l.lines.map((x) => x.itemId).sort()).toEqual(['lednice', 'mikrovlnka', 'sedacka', 'tv']); // odebraná linka se nevrátí
    expect(l.lines.find((x) => x.itemId === 'tv')?.marketValue).toBe(9000);
    expect(await db.items.count()).toBe(7);
  });

  it('soupis je součástí zálohy', async () => {
    await createBuyerList({ name: 'Zálohovaný', scope: { itemIds: ['tv'], roomIds: [], categoryIds: [] } });
    const parsed = await parseBackup((await createBackup()).blob);
    await db.buyerLists.clear();
    await restoreBackup(parsed);
    expect((await db.buyerLists.toArray())[0]?.name).toBe('Zálohovaný');
  });
});

describe('migrace databáze', () => {
  it('verze 1 → 2 zachová všechna data', async () => {
    const name = 'migrace-test';
    const old = new Dexie(name);
    old.version(1).stores({ items: 'id, name, categoryId, subcategoryId, roomId, archived, purchaseDate, updatedAt', rooms: 'id, parentId, archived, order' });
    await old.open();
    await old.table('items').add(item('x', { name: 'Stará položka', marketValue: 123 }));
    old.close();
    const neu = new DomacnostDB(name);
    await neu.open();
    expect(neu.verno).toBeGreaterThanOrEqual(2);
    expect((await neu.items.get('x'))?.name).toBe('Stará položka');
    expect(await neu.buyerLists.count()).toBe(0);
    neu.close();
  });
});
