import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../db/db';
import type { Category, Item, Room } from '../db/types';

const byOrder = <T extends { order: number; name: string }>(a: T, b: T) => a.order - b.order || a.name.localeCompare(b.name, 'cs');

export function useRooms(includeArchived = false): Room[] | undefined {
  return useLiveQuery(async () => (await db.rooms.toArray()).filter((r) => includeArchived || !r.archived).sort(byOrder), [includeArchived]);
}

export function useCategories(includeArchived = false): Category[] | undefined {
  return useLiveQuery(async () => (await db.categories.toArray()).filter((c) => includeArchived || !c.archived).sort(byOrder), [includeArchived]);
}

export function useItems(includeArchived = false): Item[] | undefined {
  return useLiveQuery(async () => (await db.items.toArray()).filter((i) => includeArchived || !i.archived), [includeArchived]);
}

export function useMap<T extends { id: string }>(arr?: T[]): Map<string, T> {
  return useMemo(() => new Map((arr ?? []).map((x) => [x.id, x])), [arr]);
}

/** Celá cesta místnosti, např. „Dětské pokoje › Pokoj Anny“. */
export function roomPath(id: string | null | undefined, map: Map<string, Room>): string {
  if (!id) return '';
  const parts: string[] = [];
  let cur = map.get(id);
  let guard = 0;
  while (cur && guard++ < 10) { parts.unshift(cur.name); cur = cur.parentId ? map.get(cur.parentId) : undefined; }
  return parts.join(' › ');
}

/** Všechny potomky místnosti (včetně ní samotné). */
export function roomDescendants(id: string, rooms: Room[]): Set<string> {
  const out = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of rooms) if (r.parentId && out.has(r.parentId) && !out.has(r.id)) { out.add(r.id); changed = true; }
  }
  return out;
}

/** Vytvoří objekt URL pro uložený soubor (a po odpojení jej uvolní). */
export function useFileUrl(fileId?: string | null): string | undefined {
  const file = useLiveQuery(() => (fileId ? db.files.get(fileId) : undefined), [fileId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) { setUrl(undefined); return; }
    const u = URL.createObjectURL(file.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

export function useSetting<T>(key: string): T | undefined {
  return useLiveQuery(async () => (await db.settings.get(key))?.value as T | undefined, [key]);
}

export function useMediaQuery(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [q]);
  return m;
}
