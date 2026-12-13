import type { Category, Item, Room } from '../db/types';
import { norm } from './format';
import { roomPath } from './hooks';

export type SortKey = 'name' | 'purchaseDate' | 'purchasePrice' | 'marketValue' | 'updatedAt' | 'room' | 'category';

export interface ItemFilters {
  q: string;
  roomIds?: Set<string> | null;
  categoryId?: string | null;
  condition?: string | null;
  warranty?: 'active' | 'expiring' | 'expired' | null;
}

export function itemMatchesQuery(i: Item, q: string, rooms: Map<string, Room>, cats: Map<string, Category>): boolean {
  if (!q.trim()) return true;
  const hay = norm([
    i.name, i.brand, i.model, i.manufacturerNumber, i.serialNumber, i.supplier, i.location, i.note,
    i.categoryId && cats.get(i.categoryId)?.name, i.subcategoryId && cats.get(i.subcategoryId)?.name,
    roomPath(i.roomId, rooms), ...(i.customFields ?? []).flatMap((f) => [f.key, f.value]),
  ].filter(Boolean).join(' '));
  return norm(q).split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

export function filterItems(items: Item[], f: ItemFilters, rooms: Map<string, Room>, cats: Map<string, Category>, todayStr: string): Item[] {
  const in60 = new Date(todayStr); in60.setDate(in60.getDate() + 60);
  const in60s = in60.toISOString().slice(0, 10);
  return items.filter((i) => {
    if (f.roomIds && !(i.roomId && f.roomIds.has(i.roomId))) return false;
    if (f.categoryId && i.categoryId !== f.categoryId && i.subcategoryId !== f.categoryId) return false;
    if (f.condition && i.condition !== f.condition) return false;
    if (f.warranty) {
      if (!i.warrantyTo) return false;
      if (f.warranty === 'active' && i.warrantyTo < todayStr) return false;
      if (f.warranty === 'expired' && i.warrantyTo >= todayStr) return false;
      if (f.warranty === 'expiring' && (i.warrantyTo < todayStr || i.warrantyTo > in60s)) return false;
    }
    return itemMatchesQuery(i, f.q, rooms, cats);
  });
}

export function sortItems(items: Item[], key: SortKey, dir: 1 | -1, rooms: Map<string, Room>, cats: Map<string, Category>): Item[] {
  const val = (i: Item): string | number => {
    switch (key) {
      case 'name': return norm(i.name);
      case 'room': return norm(roomPath(i.roomId, rooms)) || '~';
      case 'category': return norm(i.categoryId ? cats.get(i.categoryId)?.name : '') || '~';
      case 'purchaseDate': return i.purchaseDate ?? '';
      case 'updatedAt': return i.updatedAt;
      case 'purchasePrice': return i.purchasePrice ?? -1;
      case 'marketValue': return i.marketValue ?? -1;
    }
  };
  return [...items].sort((a, b) => {
    const va = val(a), vb = val(b);
    return (va < vb ? -1 : va > vb ? 1 : 0) * dir || a.name.localeCompare(b.name, 'cs');
  });
}

export interface ValueTotals { purchase: number; market: number; replacement: number; count: number }

export function totals(items: Item[]): ValueTotals {
  const t: ValueTotals = { purchase: 0, market: 0, replacement: 0, count: items.length };
  for (const i of items) {
    t.purchase += i.purchasePrice ?? 0;
    t.market += i.marketValue ?? 0;
    t.replacement += i.replacementValue ?? 0;
  }
  return t;
}
