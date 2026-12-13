// Oblasti údržby: Dům, Zahrada, Wellness… s podoblastmi (stejné členění jako v aplikaci RODINA).
import { db } from '../db/db';
import type { Item, MaintenanceArea, MaintenanceTask } from '../db/types';
import { norm, nowIso, uid } from './format';

type Def = { name: string; color: string; icon: string; children?: { name: string; color: string; icon: string }[] };

export const DEFAULT_AREAS: Def[] = [
  { name: 'Dům', color: '#5856d6', icon: 'home', children: [
    { name: 'Tepelné čerpadlo', color: '#ff9500', icon: 'thermometer' },
    { name: 'Rekuperace', color: '#32ade6', icon: 'fan' },
  ] },
  { name: 'Zahrada', color: '#34c759', icon: 'trees', children: [
    { name: 'Trávník', color: '#30a14e', icon: 'sprout' },
  ] },
  { name: 'Wellness', color: '#007aff', icon: 'waves', children: [
    { name: 'Vířivka', color: '#30b0c7', icon: 'bath' },
    { name: 'Sauna', color: '#ff6b35', icon: 'flame' },
  ] },
];

/** Vzhled podoblastí, které se vytvoří až při zařazování. */
const LOOK: Record<string, { color: string; icon: string }> = {
  'Bazén': { color: '#2f80ed', icon: 'waves' },
  'Vytápění': { color: '#ff3b30', icon: 'flame' },
  'Elektroinstalace': { color: '#ffcc00', icon: 'zap' },
  'Střecha a okapy': { color: '#8e8e93', icon: 'home' },
  'Voda a kanalizace': { color: '#32ade6', icon: 'droplets' },
  'Zabezpečení': { color: '#5856d6', icon: 'shield' },
  'Závlaha': { color: '#32ade6', icon: 'droplets' },
  'Auta': { color: '#8e8e93', icon: 'car' },
};

/** Pravidla automatického zařazení: [vzor v textu, cesta oblasti]. Pořadí je důležité. */
const RULES: [RegExp, string[]][] = [
  [/viriv|whirlpool|hanscraft|\bspa\b/, ['Wellness', 'Vířivka']],
  [/saun/, ['Wellness', 'Sauna']],
  [/bazen|\bpool/, ['Wellness', 'Bazén']],
  [/wellness/, ['Wellness']],
  [/travnik|sekani|sekack|vertikut|hnojeni/, ['Zahrada', 'Trávník']],
  [/zavlah|zavlaz|postrik/, ['Zahrada', 'Závlaha']],
  [/zahrad|ziv[yi] plot|strom|ker[ey]?\b|listi|pergol|teras|plot\b/, ['Zahrada']],
  [/tepeln\w* cerpad|daikin|altherma|\btc\b/, ['Dům', 'Tepelné čerpadlo']],
  [/rekuperac|lossnay|vzduchotechn|vetran/, ['Dům', 'Rekuperace']],
  [/kotel|kotl|krb|komin|topeni|radiator|podlahov\w* topen|vytapen/, ['Dům', 'Vytápění']],
  [/elektro|rozvadec|hromosvod|fotovolt|jistic/, ['Dům', 'Elektroinstalace']],
  [/okap|strech|strese|svod/, ['Dům', 'Střecha a okapy']],
  [/zmekcov|vodarn|kanaliz|odpad|filtr vody|septik|cov\b|studn/, ['Dům', 'Voda a kanalizace']],
  [/alarm|zabezpec|kamer|eza\b/, ['Dům', 'Zabezpečení']],
  [/pneu|\bauta?\b|vozidl|\bstk\b|prezuti/, ['Auta']],
];

/** Navržená cesta oblasti pro úkol (např. ['Wellness', 'Vířivka']). */
export function suggestAreaPath(task: Pick<MaintenanceTask, 'title' | 'description' | 'area'>, item?: Pick<Item, 'name' | 'note'> | null): string[] {
  // 1) textová oblast z RODINY „Wellness › Vířivka“
  if (task.area?.includes('›')) return task.area.split('›').map((s) => s.trim()).filter(Boolean).slice(0, 2);
  // 2) zařízení vzniklé z oblasti RODINY (poznámka „Oblast: Wellness“)
  const parent = item?.note?.match(/^Oblast: (.+)$/m)?.[1]?.trim();
  if (parent && item) return [parent, item.name];
  // 3) klíčová slova
  const text = norm([task.title, task.description, task.area, item?.name].filter(Boolean).join(' '));
  for (const [re, path] of RULES) if (re.test(text)) return path;
  if (task.area?.trim()) return [task.area.trim()];
  return ['Dům'];
}

const byName = (list: MaintenanceArea[], name: string, parentId: string | null) =>
  list.find((a) => !a.archived && norm(a.name) === norm(name) && (a.parentId ?? null) === parentId);

/** Najde nebo vytvoří oblast podle cesty (max. 2 úrovně). Volat uvnitř transakce s db.areas. */
export async function ensureAreaPath(path: string[], cache?: MaintenanceArea[], look?: { color?: string; icon?: string }): Promise<string> {
  const list = cache ?? (await db.areas.toArray());
  let parentId: string | null = null;
  for (let i = 0; i < Math.min(2, path.length); i++) {
    const name = path[i];
    let a = byName(list, name, parentId);
    if (!a) {
      const l = (i === path.length - 1 ? look : undefined) ?? LOOK[name] ?? DEFAULT_AREAS.find((d) => d.name === name) ?? { color: '#8e8e93', icon: 'wrench' };
      const ts = nowIso();
      a = { id: uid(), name, parentId, color: l.color ?? '#8e8e93', icon: l.icon ?? 'wrench', order: list.length, createdAt: ts, updatedAt: ts, archived: 0 };
      await db.areas.add(a); list.push(a);
    }
    parentId = a.id;
  }
  return parentId!;
}

/** Výchozí oblasti – jen jednou (smazané/přejmenované se znovu nevytvoří). */
export async function ensureDefaultAreas(): Promise<void> {
  await db.transaction('rw', db.areas, db.settings, async () => {
    if (await db.settings.get('areasSeeded')) return;
    const list = await db.areas.toArray();
    for (const d of DEFAULT_AREAS) {
      await ensureAreaPath([d.name], list, d);
      for (const c of d.children ?? []) await ensureAreaPath([d.name, c.name], list, c);
    }
    await db.settings.put({ key: 'areasSeeded', value: nowIso() });
  });
}

/** Zařadí do oblastí úkoly, které ještě zařazené nejsou (areaId === undefined). Ručně nastavené nemění. */
export async function autoAssignAreas(): Promise<number> {
  let n = 0;
  await db.transaction('rw', db.areas, db.tasks, db.items, async () => {
    const tasks = (await db.tasks.toArray()).filter((t) => t.areaId === undefined);
    if (!tasks.length) return;
    const list = await db.areas.toArray();
    for (const t of tasks) {
      const item = t.itemId ? await db.items.get(t.itemId) : null;
      const areaId = await ensureAreaPath(suggestAreaPath(t, item), list);
      await db.tasks.update(t.id, { areaId, areaAuto: true });
      n++;
    }
  });
  return n;
}

export async function initAreas(): Promise<void> {
  await ensureDefaultAreas();
  await autoAssignAreas();
  const { initServiceLinks } = await import('./service');
  await initServiceLinks();
  const { initSeasons } = await import('./seasons');
  await initSeasons();
}

/** „Wellness › Vířivka“ */
export function areaPath(id: string | null | undefined, map: Map<string, MaintenanceArea>): string {
  const a = id ? map.get(id) : undefined;
  if (!a) return '';
  const p = a.parentId ? map.get(a.parentId) : undefined;
  return p ? `${p.name} › ${a.name}` : a.name;
}

export function topArea(id: string | null | undefined, map: Map<string, MaintenanceArea>): MaintenanceArea | undefined {
  const a = id ? map.get(id) : undefined;
  return a?.parentId ? map.get(a.parentId) ?? a : a;
}

/** Seřazený strom pro výběry: [oblast, ...podoblasti]. */
export function areaTree(list: MaintenanceArea[]): { area: MaintenanceArea; children: MaintenanceArea[] }[] {
  const live = list.filter((a) => !a.archived).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'cs'));
  return live.filter((a) => !a.parentId || !live.some((p) => p.id === a.parentId)).map((area) => ({ area, children: live.filter((c) => c.parentId === area.id) }));
}

export async function saveArea(a: Partial<MaintenanceArea> & { name: string }): Promise<string> {
  const ts = nowIso();
  if (a.id) { await db.areas.update(a.id, { ...a, updatedAt: ts }); return a.id; }
  const id = uid();
  await db.areas.add({ id, name: a.name, parentId: a.parentId ?? null, color: a.color ?? '#8e8e93', icon: a.icon ?? 'wrench', order: a.order ?? (await db.areas.count()), contactId: a.contactId ?? null, createdAt: ts, updatedAt: ts, archived: 0 });
  return id;
}

/** Archivace oblasti: úkoly se přesunou do nadřazené oblasti (nebo zůstanou bez oblasti), podoblasti pod nadřazenou. */
export async function archiveArea(id: string): Promise<void> {
  await db.transaction('rw', db.areas, db.tasks, db.activity, async () => {
    const a = await db.areas.get(id);
    if (!a) return;
    const target = a.parentId ?? null;
    await db.tasks.where('areaId').equals(id).modify({ areaId: target, areaAuto: false, updatedAt: nowIso() });
    await db.areas.where('parentId').equals(id).modify({ parentId: target });
    await db.areas.update(id, { archived: 1, updatedAt: nowIso() });
    await db.activity.add({ id: uid(), at: nowIso(), entity: 'area', entityId: id, text: `Odstraněna oblast údržby „${a.name}“` });
  });
}
