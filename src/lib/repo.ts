// Datová vrstva: všechny zápisy do databáze jdou přes tyto funkce,
// aby se konzistentně zapisovala historie (aktivity, ocenění) a časová razítka.
import { db } from '../db/db';
import type {
  ActivityEntity, Category, Contact, DocumentRecord, Item, MaintenanceTask, Room,
  ServiceRecord, TaskLog, Valuation, ValuationType,
} from '../db/types';
import { nowIso, today, uid } from './format';
import { computeNextDue } from './schedule';

export async function logActivity(entity: ActivityEntity, text: string, entityId?: string) {
  await db.activity.add({ id: uid(), at: nowIso(), entity, entityId, text });
}

type Draft<T> = Omit<T, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

// ─── Inventář ────────────────────────────────────────────────

const VAL_FIELDS: [keyof Item, ValuationType][] = [
  ['purchasePrice', 'purchase'],
  ['marketValue', 'market'],
  ['replacementValue', 'replacement'],
];

/**
 * Uloží položku. Při změně kterékoli ze tří hodnot se automaticky zapíše
 * záznam do historie ocenění (datum, nová hodnota, typ, poznámka).
 */
export async function saveItem(draft: Draft<Item>, valuationNote?: string): Promise<string> {
  return db.transaction('rw', db.items, db.valuations, db.activity, async () => {
    const ts = nowIso();
    const prev = draft.id ? await db.items.get(draft.id) : undefined;
    const id = draft.id ?? uid();
    const item: Item = { ...(prev ?? {}), ...draft, id, createdAt: prev?.createdAt ?? ts, updatedAt: ts, archived: draft.archived ?? prev?.archived ?? 0 } as Item;
    let valuationChanged = false;
    for (const [field, type] of VAL_FIELDS) {
      const nv = item[field] as number | null | undefined;
      const ov = prev?.[field] as number | null | undefined;
      if (typeof nv === 'number' && nv !== ov) {
        valuationChanged = true;
        const date = type === 'purchase' ? item.purchaseDate || today() : item.lastValuationDate || today();
        await db.valuations.add({ id: uid(), itemId: id, date, type, value: nv, note: valuationNote || (prev ? 'Úprava hodnoty v kartě položky' : 'Počáteční hodnota'), createdAt: ts });
      }
    }
    if (valuationChanged && !item.lastValuationDate && (item.marketValue != null || item.replacementValue != null)) {
      item.lastValuationDate = today();
    }
    await db.items.put(item);
    await logActivity('item', prev ? `Upravena položka „${item.name}“` : `Přidána položka „${item.name}“`, id);
    return id;
  });
}

/** Přidá ocenění do historie a aktualizuje aktuální hodnotu položky (pokud je ocenění nejnovější). */
export async function addValuation(v: Omit<Valuation, 'id' | 'createdAt'>) {
  await db.transaction('rw', db.items, db.valuations, db.activity, async () => {
    const item = await db.items.get(v.itemId);
    if (!item) throw new Error('Položka neexistuje');
    await db.valuations.add({ ...v, id: uid(), createdAt: nowIso() });
    const field = VAL_FIELDS.find(([, t]) => t === v.type)![0];
    const latest = (await db.valuations.where('[itemId+type]').equals([v.itemId, v.type]).toArray())
      .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)))
      .pop();
    const patch: Partial<Item> = { updatedAt: nowIso() };
    if (latest) (patch as Record<string, unknown>)[field] = latest.value;
    if (v.type !== 'purchase' && (!item.lastValuationDate || v.date >= item.lastValuationDate)) patch.lastValuationDate = v.date;
    await db.items.update(v.itemId, patch);
    await logActivity('valuation', `Nové ocenění „${item.name}“`, v.itemId);
  });
}

export async function deleteValuation(id: string) {
  await db.valuations.delete(id);
}

export async function duplicateItem(id: string): Promise<string> {
  const src = await db.items.get(id);
  if (!src) throw new Error('Položka neexistuje');
  const { id: _omit, createdAt: _c, updatedAt: _u, ...rest } = src;
  void _omit; void _c; void _u;
  return saveItem({ ...rest, name: `${src.name} (kopie)`, serialNumber: undefined, manufacturerNumber: undefined, coverPhotoId: null }, 'Kopie položky');
}

export async function moveItems(ids: string[], roomId: string | null) {
  await db.transaction('rw', db.items, db.rooms, db.activity, async () => {
    const room = roomId ? await db.rooms.get(roomId) : null;
    await db.items.where('id').anyOf(ids).modify({ roomId, updatedAt: nowIso() });
    await logActivity('item', `Přesunuto ${ids.length} položek do „${room?.name ?? 'bez místnosti'}“`);
  });
}

export async function setArchived(table: 'items' | 'rooms' | 'categories' | 'tasks' | 'services' | 'contacts' | 'documents', id: string, archived: boolean) {
  const entityMap = { items: 'item', rooms: 'room', categories: 'category', tasks: 'task', services: 'service', contacts: 'contact', documents: 'document' } as const;
  await db.transaction('rw', db.table(table), db.activity, async () => {
    const rec = await db.table(table).get(id);
    await db.table(table).update(id, { archived: archived ? 1 : 0, updatedAt: nowIso() });
    const name = rec?.name ?? rec?.title ?? 'záznam';
    await logActivity(entityMap[table], `${archived ? 'Archivováno' : 'Obnoveno z archivu'}: „${name}“`, id);
  });
}

/** Definitivní smazání položky včetně jejích ocenění a příloh. Úkoly a servis zůstanou zachovány (bez vazby). */
export async function hardDeleteItem(id: string) {
  await db.transaction('rw', [db.items, db.valuations, db.documents, db.files, db.tasks, db.services, db.activity], async () => {
    const item = await db.items.get(id);
    const docs = await db.documents.where('itemId').equals(id).toArray();
    await db.files.bulkDelete(docs.map((d) => d.fileId));
    await db.documents.bulkDelete(docs.map((d) => d.id));
    await db.valuations.where('itemId').equals(id).delete();
    await db.tasks.where('itemId').equals(id).modify({ itemId: null, area: item?.name });
    await db.services.where('itemId').equals(id).modify({ itemId: null, note: `Původní zařízení: ${item?.name ?? ''}` });
    await db.items.delete(id);
    await logActivity('item', `Trvale smazána položka „${item?.name ?? ''}“`);
  });
}

// ─── Místnosti ───────────────────────────────────────────────

export async function saveRoom(draft: Draft<Room>): Promise<string> {
  const ts = nowIso();
  const prev = draft.id ? await db.rooms.get(draft.id) : undefined;
  const id = draft.id ?? uid();
  const order = draft.order ?? (await db.rooms.count());
  await db.rooms.put({ ...(prev ?? {}), ...draft, id, order, createdAt: prev?.createdAt ?? ts, updatedAt: ts, archived: draft.archived ?? prev?.archived ?? 0 } as Room);
  await logActivity('room', prev ? `Upravena místnost „${draft.name}“` : `Přidána místnost „${draft.name}“`, id);
  return id;
}

/** Smaže místnost; položky a podřízené prostory přesune do cílové místnosti (nebo bez místnosti). */
export async function deleteRoom(id: string, moveTo: string | null) {
  await db.transaction('rw', [db.rooms, db.items, db.tasks, db.documents, db.files, db.activity], async () => {
    const room = await db.rooms.get(id);
    await db.items.where('roomId').equals(id).modify({ roomId: moveTo, updatedAt: nowIso() });
    await db.tasks.where('roomId').equals(id).modify({ roomId: moveTo });
    await db.documents.where('roomId').equals(id).modify({ roomId: moveTo });
    await db.rooms.where('parentId').equals(id).modify({ parentId: room?.parentId ?? null });
    if (room?.photoId) await db.files.delete(room.photoId);
    await db.rooms.delete(id);
    await logActivity('room', `Smazána místnost „${room?.name ?? ''}“`);
  });
}

// ─── Kategorie ───────────────────────────────────────────────

export async function saveCategory(draft: Draft<Category>): Promise<string> {
  const ts = nowIso();
  const prev = draft.id ? await db.categories.get(draft.id) : undefined;
  const id = draft.id ?? uid();
  const order = draft.order ?? (await db.categories.count());
  await db.categories.put({ ...(prev ?? {}), ...draft, id, order, createdAt: prev?.createdAt ?? ts, updatedAt: ts, archived: draft.archived ?? prev?.archived ?? 0 } as Category);
  await logActivity('category', prev ? `Upravena kategorie „${draft.name}“` : `Přidána kategorie „${draft.name}“`, id);
  return id;
}

export async function deleteCategory(id: string, moveTo: string | null) {
  await db.transaction('rw', [db.categories, db.items, db.tasks, db.activity], async () => {
    const cat = await db.categories.get(id);
    const subs = await db.categories.where('parentId').equals(id).toArray();
    const ids = [id, ...subs.map((s) => s.id)];
    await db.items.where('categoryId').anyOf(ids).modify({ categoryId: moveTo, subcategoryId: null });
    await db.items.where('subcategoryId').anyOf(ids).modify({ subcategoryId: null });
    await db.tasks.where('categoryId').anyOf(ids).modify({ categoryId: moveTo });
    if (cat?.parentId) {
      // mazání podkategorie – položky zůstávají v nadřazené kategorii
    }
    await db.categories.bulkDelete(ids);
    await logActivity('category', `Smazána kategorie „${cat?.name ?? ''}“`);
  });
}

// ─── Údržba ──────────────────────────────────────────────────

export async function saveTask(draft: Draft<MaintenanceTask>): Promise<string> {
  const ts = nowIso();
  const prev = draft.id ? await db.tasks.get(draft.id) : undefined;
  const id = draft.id ?? uid();
  await db.tasks.put({ ...(prev ?? {}), ...draft, id, createdAt: prev?.createdAt ?? ts, updatedAt: ts, archived: draft.archived ?? prev?.archived ?? 0 } as MaintenanceTask);
  await logActivity('task', prev ? `Upraven úkol „${draft.title}“` : `Přidán úkol údržby „${draft.title}“`, id);
  return id;
}

export interface CompletionInput {
  date: string;
  activity: string;
  cost?: number | null;
  note?: string;
  person?: string;
  /** Ručně zvolený další termín (jinak se vypočte podle frekvence). */
  nextDueOverride?: string;
}

/** Zaznamená provedení úkolu do historie a automaticky vypočte další termín. */
export async function completeTask(taskId: string, input: CompletionInput): Promise<{ logId: string; nextDue?: string }> {
  return db.transaction('rw', db.tasks, db.taskLogs, db.activity, async () => {
    const task = await db.tasks.get(taskId);
    if (!task) throw new Error('Úkol neexistuje');
    const log: TaskLog = { id: uid(), taskId, date: input.date, activity: input.activity, cost: input.cost ?? null, note: input.note, person: input.person, createdAt: nowIso() };
    await db.taskLogs.add(log);
    const nextDue = input.nextDueOverride || computeNextDue(input.date, task.frequency, task.customInterval, task.customUnit);
    await db.tasks.update(taskId, {
      lastDone: input.date,
      nextDue,
      actualCost: input.cost ?? task.actualCost ?? null,
      status: task.frequency === 'once' && !input.nextDueOverride ? 'done' : task.status === 'done' ? 'active' : task.status,
      updatedAt: nowIso(),
    });
    await logActivity('task', `Provedeno: „${task.title}“`, taskId);
    return { logId: log.id, nextDue };
  });
}

export async function deleteTaskLog(id: string) {
  await db.transaction('rw', db.taskLogs, db.documents, db.files, async () => {
    const docs = await db.documents.where('taskLogId').equals(id).toArray();
    await db.documents.where('taskLogId').equals(id).modify({ taskLogId: null });
    void docs;
    await db.taskLogs.delete(id);
  });
}

export async function hardDeleteTask(id: string) {
  await db.transaction('rw', db.tasks, db.taskLogs, db.documents, db.activity, async () => {
    const t = await db.tasks.get(id);
    await db.taskLogs.where('taskId').equals(id).delete();
    await db.documents.where('taskId').equals(id).modify({ taskId: null, taskLogId: null });
    await db.tasks.delete(id);
    await logActivity('task', `Trvale smazán úkol „${t?.title ?? ''}“`);
  });
}

// ─── Servis ──────────────────────────────────────────────────

export async function saveService(draft: Draft<ServiceRecord>): Promise<string> {
  const ts = nowIso();
  const prev = draft.id ? await db.services.get(draft.id) : undefined;
  const id = draft.id ?? uid();
  await db.services.put({ ...(prev ?? {}), ...draft, id, createdAt: prev?.createdAt ?? ts, updatedAt: ts, archived: draft.archived ?? prev?.archived ?? 0 } as ServiceRecord);
  const item = draft.itemId ? await db.items.get(draft.itemId) : undefined;
  await logActivity('service', `${prev ? 'Upraven' : 'Nový'} servisní záznam${item ? ` – ${item.name}` : ''}`, id);
  return id;
}

export async function hardDeleteService(id: string) {
  await db.transaction('rw', db.services, db.documents, db.activity, async () => {
    await db.documents.where('serviceId').equals(id).modify({ serviceId: null });
    await db.services.delete(id);
    await logActivity('service', 'Trvale smazán servisní záznam');
  });
}

export async function saveContact(draft: Draft<Contact>): Promise<string> {
  const ts = nowIso();
  const prev = draft.id ? await db.contacts.get(draft.id) : undefined;
  const id = draft.id ?? uid();
  await db.contacts.put({ ...(prev ?? {}), ...draft, id, createdAt: prev?.createdAt ?? ts, updatedAt: ts, archived: draft.archived ?? prev?.archived ?? 0 } as Contact);
  await logActivity('contact', `${prev ? 'Upraven' : 'Přidán'} kontakt „${draft.name}“`, id);
  return id;
}

export async function hardDeleteContact(id: string) {
  await db.transaction('rw', [db.contacts, db.services, db.tasks, db.items, db.areas], async () => {
    await db.services.where('contactId').equals(id).modify({ contactId: null });
    await db.tasks.where('contactId').equals(id).modify({ contactId: null });
    await db.areas.where('contactId').equals(id).modify({ contactId: null });
    await db.items.filter((i) => i.contactId === id).modify({ contactId: null });
    await db.contacts.delete(id);
  });
}

// ─── Dokumenty ───────────────────────────────────────────────

export async function updateDocument(id: string, patch: Partial<DocumentRecord>) {
  await db.documents.update(id, { ...patch, updatedAt: nowIso() });
}

export async function hardDeleteDocument(id: string) {
  await db.transaction('rw', db.documents, db.files, db.items, db.activity, async () => {
    const d = await db.documents.get(id);
    if (!d) return;
    await db.files.delete(d.fileId);
    await db.items.filter((i) => i.coverPhotoId === id).modify({ coverPhotoId: null });
    await db.documents.delete(id);
    await logActivity('document', `Trvale smazán dokument „${d.name}“`);
  });
}
