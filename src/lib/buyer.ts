// Soupisy vybavení pro budoucího kupce.
import { db } from '../db/db';
import type { BuyerLine, BuyerList, Category, Item, Room } from '../db/types';
import { nowIso, uid } from './format';
import { roomDescendants, roomPath } from './hooks';
import { CONDITION_LABELS } from './labels';
import { logActivity } from './repo';
import { toCsv } from './stats';

export type BuyerScope = BuyerList['scope'];

export const emptyScope = (): BuyerScope => ({ itemIds: [], roomIds: [], categoryIds: [], excludedIds: [] });

/** Položky odpovídající rozsahu: vybrané položky + celé místnosti (vč. podřízených) + celé kategorie (vč. podkategorií). */
export function resolveScope(scope: BuyerScope, items: Item[], rooms: Room[]): Item[] {
  const roomIds = new Set<string>();
  for (const r of scope.roomIds) roomDescendants(r, rooms).forEach((x) => roomIds.add(x));
  const cats = new Set(scope.categoryIds);
  const ids = new Set(scope.itemIds);
  const excluded = new Set(scope.excludedIds ?? []);
  return items.filter((i) => !i.archived && !excluded.has(i.id) && (
    ids.has(i.id) || (i.roomId && roomIds.has(i.roomId)) || (i.categoryId && cats.has(i.categoryId)) || (i.subcategoryId && cats.has(i.subcategoryId))
  ));
}

export function makeLines(items: Item[], rooms: Map<string, Room>, cats: Map<string, Category>): BuyerLine[] {
  return items.map((i) => ({
    itemId: i.id, name: i.name, brand: i.brand, model: i.model,
    room: roomPath(i.roomId, rooms) || undefined,
    category: [i.categoryId && cats.get(i.categoryId)?.name, i.subcategoryId && cats.get(i.subcategoryId)?.name].filter(Boolean).join(' › ') || undefined,
    purchaseDate: i.purchaseDate, purchasePrice: i.purchasePrice ?? null, marketValue: i.marketValue ?? null,
    replacementValue: i.replacementValue ?? null, condition: i.condition, warrantyTo: i.warrantyTo,
  })).sort((a, b) => (a.room ?? '~').localeCompare(b.room ?? '~', 'cs') || a.name.localeCompare(b.name, 'cs'));
}

export interface LineTotals { count: number; purchase: number; market: number; replacement: number; missingMarket: number }

export function lineTotals(lines: BuyerLine[]): LineTotals {
  const t: LineTotals = { count: lines.length, purchase: 0, market: 0, replacement: 0, missingMarket: 0 };
  for (const l of lines) {
    t.purchase += l.purchasePrice ?? 0;
    t.market += l.marketValue ?? 0;
    t.replacement += l.replacementValue ?? 0;
    if (l.marketValue == null) t.missingMarket++;
  }
  return t;
}

/** Součty podle místností (pro přehled v soupisu). */
export function groupLines(lines: BuyerLine[], by: 'room' | 'category'): { key: string; lines: BuyerLine[]; totals: LineTotals }[] {
  const m = new Map<string, BuyerLine[]>();
  for (const l of lines) {
    const k = (by === 'room' ? l.room : l.category?.split(' › ')[0]) || (by === 'room' ? 'Bez místnosti' : 'Bez kategorie');
    m.set(k, [...(m.get(k) ?? []), l]);
  }
  return [...m.entries()].map(([key, ls]) => ({ key, lines: ls, totals: lineTotals(ls) }));
}

async function context() {
  const [items, rooms, cats] = await Promise.all([db.items.toArray(), db.rooms.toArray(), db.categories.toArray()]);
  return { items, rooms, roomMap: new Map(rooms.map((r) => [r.id, r])), catMap: new Map(cats.map((c) => [c.id, c])) };
}

const uniq = (a: string[]) => [...new Set(a)];

export async function createBuyerList(data: { name: string; buyer?: string; askingPrice?: number | null; note?: string; scope: BuyerScope }): Promise<string> {
  const c = await context();
  const ts = nowIso();
  const list: BuyerList = {
    id: uid(), name: data.name.trim() || 'Vybavení pro kupce', buyer: data.buyer?.trim() || undefined,
    askingPrice: data.askingPrice ?? null, note: data.note?.trim() || undefined,
    scope: { ...emptyScope(), ...data.scope },
    lines: makeLines(resolveScope(data.scope, c.items, c.rooms), c.roomMap, c.catMap),
    snapshotAt: ts, createdAt: ts, updatedAt: ts,
  };
  await db.transaction('rw', db.buyerLists, db.activity, async () => {
    await db.buyerLists.add(list);
    await logActivity('buyer', `Vytvořen soupis pro kupce „${list.name}“ (${list.lines.length} položek)`, list.id);
  });
  return list.id;
}

/** Přidá do soupisu další položky / místnosti / kategorie. Stávající řádky (a jejich ceny) zůstanou beze změny. */
export async function addToBuyerList(id: string, scope: BuyerScope): Promise<number> {
  const c = await context();
  let added = 0;
  await db.transaction('rw', db.buyerLists, db.activity, async () => {
    const l = await db.buyerLists.get(id);
    if (!l) throw new Error('Soupis nenalezen');
    const addIds = resolveScope({ ...scope, excludedIds: [] }, c.items, c.rooms).map((i) => i.id);
    const next: BuyerScope = {
      itemIds: uniq([...l.scope.itemIds, ...scope.itemIds]),
      roomIds: uniq([...l.scope.roomIds, ...scope.roomIds]),
      categoryIds: uniq([...l.scope.categoryIds, ...scope.categoryIds]),
      excludedIds: (l.scope.excludedIds ?? []).filter((x) => !addIds.includes(x)),
    };
    const have = new Set(l.lines.map((x) => x.itemId));
    const newItems = c.items.filter((i) => addIds.includes(i.id) && !have.has(i.id) && !i.archived);
    added = newItems.length;
    const lines = [...l.lines, ...makeLines(newItems, c.roomMap, c.catMap)]
      .sort((a, b) => (a.room ?? '~').localeCompare(b.room ?? '~', 'cs') || a.name.localeCompare(b.name, 'cs'));
    await db.buyerLists.update(id, { scope: next, lines, updatedAt: nowIso() });
    await logActivity('buyer', `Do soupisu „${l.name}“ přidáno ${added} položek`, id);
  });
  return added;
}

/** Načte znovu položky a ceny podle aktuálního inventáře (celé místnosti/kategorie zahrnou i nově přidané věci). */
export async function refreshBuyerList(id: string): Promise<void> {
  const c = await context();
  await db.transaction('rw', db.buyerLists, db.activity, async () => {
    const l = await db.buyerLists.get(id);
    if (!l) return;
    const lines = makeLines(resolveScope(l.scope, c.items, c.rooms), c.roomMap, c.catMap);
    const ts = nowIso();
    await db.buyerLists.update(id, { lines, snapshotAt: ts, updatedAt: ts });
    await logActivity('buyer', `Soupis „${l.name}“ aktualizován podle inventáře (${lines.length} položek)`, id);
  });
}

/** Odebere položku ze soupisu (a zabrání jejímu návratu při aktualizaci přes celou místnost/kategorii). */
export async function removeBuyerLine(id: string, itemId: string): Promise<void> {
  await db.transaction('rw', db.buyerLists, async () => {
    const l = await db.buyerLists.get(id);
    if (!l) return;
    await db.buyerLists.update(id, {
      lines: l.lines.filter((x) => x.itemId !== itemId),
      scope: { ...l.scope, itemIds: l.scope.itemIds.filter((x) => x !== itemId), excludedIds: uniq([...(l.scope.excludedIds ?? []), itemId]) },
      updatedAt: nowIso(),
    });
  });
}

export function buyerCsv(l: BuyerList): Blob {
  const t = lineTotals(l.lines);
  const rows: (string | number | null | undefined)[][] = [
    [l.name], ...(l.buyer ? [['Kupující', l.buyer]] : []), ['Stav k', l.snapshotAt.slice(0, 10)], [],
    ['Název', 'Značka', 'Model', 'Místnost', 'Kategorie', 'Stav', 'Datum pořízení', 'Záruka do', 'Pořizovací cena', 'Aktuální hodnota', 'Reprodukční hodnota'],
    ...l.lines.map((x) => [x.name, x.brand, x.model, x.room, x.category, x.condition ? CONDITION_LABELS[x.condition] : '', x.purchaseDate, x.warrantyTo, x.purchasePrice, x.marketValue, x.replacementValue]),
    [],
    ['Celkem', '', '', '', '', '', '', '', t.purchase, t.market, t.replacement],
    ...(l.askingPrice != null ? [['Cena pro kupce', '', '', '', '', '', '', '', '', l.askingPrice]] : []),
  ];
  return toCsv(rows);
}
