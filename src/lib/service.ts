// Propojení údržby, servisu, kontaktů a návodů.
import { db } from '../db/db';
import type { Contact, DocumentRecord, Item, MaintenanceArea, MaintenanceTask, ServiceType } from '../db/types';
import { norm, nowIso } from './format';
import { suggestAreaPath } from './areas';

/** Úkoly, které obvykle provádí odborná firma (servis, revize, kominík…). Výměnu filtrů apod. dělá domácnost sama. */
const FIRM_RE = /servis|reviz|kominik|spalin|\bstk\b|odborn|kalibrac|tlakov\w* zkous|cisteni komin|udrzba kotle/;

export function suggestPerformer(task: Pick<MaintenanceTask, 'title' | 'contactId'>): 'self' | 'firm' {
  if (task.contactId) return 'firm';
  return FIRM_RE.test(norm(task.title)) ? 'firm' : 'self';
}

export interface ContactRef { contact: Contact; source: 'úkol' | 'zařízení' | 'oblast' }

/** Firma pro úkol: přímo u úkolu → u zařízení → u podoblasti → u oblasti. */
export function effectiveContact(task: Pick<MaintenanceTask, 'contactId' | 'areaId'>, item: Pick<Item, 'contactId'> | null | undefined,
  areas: Map<string, MaintenanceArea>, contacts: Map<string, Contact>): ContactRef | null {
  const ok = (id?: string | null) => (id ? contacts.get(id) : undefined);
  const live = (c?: Contact) => (c && !c.archived ? c : undefined);
  let c = live(ok(task.contactId));
  if (c) return { contact: c, source: 'úkol' };
  c = live(ok(item?.contactId));
  if (c) return { contact: c, source: 'zařízení' };
  const a = task.areaId ? areas.get(task.areaId) : undefined;
  c = live(ok(a?.contactId)) ?? live(ok(a?.parentId ? areas.get(a.parentId)?.contactId : undefined));
  if (c) return { contact: c, source: 'oblast' };
  return null;
}

export const MANUAL_CATEGORIES: DocumentRecord['category'][] = ['manual', 'datasheet', 'warranty', 'revision', 'project', 'service', 'house', 'other', 'invoice', 'receipt'];

/** Návody a dokumenty k úkolu: ze zařízení, z oblasti a nadřazené oblasti (bez fotografií). */
export async function relatedDocs(task: Pick<MaintenanceTask, 'itemId' | 'areaId'>): Promise<(DocumentRecord & { from: string })[]> {
  const out: (DocumentRecord & { from: string })[] = [];
  const add = (list: DocumentRecord[], from: string) => {
    for (const d of list) if (!d.archived && d.category !== 'photo' && !out.some((x) => x.id === d.id)) out.push({ ...d, from });
  };
  if (task.itemId) add(await db.documents.where('itemId').equals(task.itemId).toArray(), 'zařízení');
  if (task.areaId) {
    const a = await db.areas.get(task.areaId);
    add(await db.documents.where('areaId').equals(task.areaId).toArray(), a?.name ?? 'oblast');
    if (a?.parentId) add(await db.documents.where('areaId').equals(a.parentId).toArray(), (await db.areas.get(a.parentId))?.name ?? 'oblast');
  }
  const order = (d: DocumentRecord) => (d.category === 'manual' ? 0 : d.category === 'datasheet' ? 1 : 2);
  return out.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'cs'));
}

/**
 * Doplní vazby jen do prázdných polí (nic nepřepisuje):
 * - úkolům bez určení, kdo je provádí (podle názvu / firmy),
 * - zařízením bez servisní firmy firmu z posledního servisního záznamu,
 * - oblastem bez firmy firmu, pokud všechny jejich úkoly s firmou mají tutéž.
 */
export async function initServiceLinks(): Promise<void> {
  await db.transaction('rw', db.tasks, db.items, db.services, db.areas, async () => {
    for (const t of await db.tasks.toArray()) {
      if (t.performer === undefined) await db.tasks.update(t.id, { performer: suggestPerformer(t), performerAuto: true });
    }
    const services = (await db.services.toArray()).filter((s) => !s.archived && s.itemId && s.contactId).sort((a, b) => b.date.localeCompare(a.date));
    for (const it of await db.items.toArray()) {
      if (it.contactId !== undefined) continue;
      const s = services.find((x) => x.itemId === it.id);
      if (s) await db.items.update(it.id, { contactId: s.contactId });
    }
    const tasks = await db.tasks.toArray();
    for (const a of await db.areas.toArray()) {
      if (a.contactId !== undefined || a.archived) continue;
      const ids = [...new Set(tasks.filter((t) => !t.archived && t.areaId === a.id && t.contactId).map((t) => t.contactId!))];
      if (ids.length === 1) await db.areas.update(a.id, { contactId: ids[0], updatedAt: nowIso() });
    }
  });
}

export function serviceTypeForTask(title: string): ServiceType {
  const n = norm(title);
  if (/reviz/.test(n)) return 'revision';
  if (/oprav|poruch|zavad|reklamac/.test(n)) return 'repair';
  if (/prohlid|kontrol|servis/.test(n)) return 'inspection';
  return 'maintenance';
}

/** Firma pro úkol načtená přímo z databáze (pro dokončení úkolu). */
export async function contactForTask(task: MaintenanceTask): Promise<string | null> {
  const [item, areas, contacts] = await Promise.all([
    task.itemId ? db.items.get(task.itemId) : undefined, db.areas.toArray(), db.contacts.toArray(),
  ]);
  return effectiveContact(task, item, new Map(areas.map((a) => [a.id, a])), new Map(contacts.map((c) => [c.id, c])))?.contact.id ?? null;
}

/**
 * Oblast servisního zásahu (pro rozdělení v Servisu): z úkolu, ze kterého vznikl → z úkolů téhož zařízení
 * (přednostně servisních) → návrh podle zařízení a popisu. Nic se neukládá.
 */
export function serviceAreaId(
  s: Pick<import('../db/types').ServiceRecord, 'taskId' | 'itemId' | 'repair' | 'fault'>,
  tasks: MaintenanceTask[], items: Map<string, Item>, areas: MaintenanceArea[],
): string | null {
  const live = new Set(areas.filter((a) => !a.archived).map((a) => a.id));
  const ok = (id?: string | null) => (id && live.has(id) ? id : null);
  const byTask = s.taskId ? ok(tasks.find((t) => t.id === s.taskId)?.areaId) : null;
  if (byTask) return byTask;
  if (s.itemId) {
    const own = tasks.filter((t) => t.itemId === s.itemId && ok(t.areaId));
    const t = own.find((x) => x.performer === 'firm') ?? own[0];
    if (t) return t.areaId!;
  }
  const item = s.itemId ? items.get(s.itemId) : undefined;
  if (!item && !s.repair && !s.fault) return null;
  const path = suggestAreaPath({ title: [s.repair, s.fault].filter(Boolean).join(' ') }, item);
  const top = areas.find((a) => !a.archived && !a.parentId && a.name === path[0]);
  const sub = top && path[1] ? areas.find((a) => !a.archived && a.parentId === top.id && a.name === path[1]) : undefined;
  return sub?.id ?? top?.id ?? null;
}
