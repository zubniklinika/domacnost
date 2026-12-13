import { db } from '../db/db';

export interface StorageInfo {
  usage: number;
  quota: number;
  ratio: number;
  persisted: boolean | null;
  supported: boolean;
}

export async function getStorageInfo(): Promise<StorageInfo> {
  if (!navigator.storage?.estimate) return { usage: 0, quota: 0, ratio: 0, persisted: null, supported: false };
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null;
  return { usage, quota, ratio: quota ? usage / quota : 0, persisted, supported: true };
}

/** Požádá prohlížeč o trvalé úložiště, aby data nebyla automaticky odstraněna. */
export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  try { return await navigator.storage.persist(); } catch { return false; }
}

export const STORAGE_WARN_RATIO = 0.8;

export interface IntegrityIssue {
  kind: string;
  message: string;
  count: number;
}

/** Kontrola konzistence databáze (osiřelé vazby, chybějící soubory). */
export async function checkIntegrity(): Promise<IntegrityIssue[]> {
  const [rooms, cats, items, docs, fileKeys, tasks, logs, services, contacts, vals] = await Promise.all([
    db.rooms.toArray(), db.categories.toArray(), db.items.toArray(), db.documents.toArray(),
    db.files.toCollection().primaryKeys(), db.tasks.toArray(), db.taskLogs.toArray(),
    db.services.toArray(), db.contacts.toArray(), db.valuations.toArray(),
  ]);
  const has = (arr: { id: string }[]) => { const s = new Set(arr.map((x) => x.id)); return (id?: string | null) => !id || s.has(id); };
  const room = has(rooms), cat = has(cats), item = has(items), task = has(tasks), contact = has(contacts), svc = has(services);
  const files = new Set(fileKeys as string[]);
  const issues: IntegrityIssue[] = [];
  const add = (kind: string, message: string, count: number) => count && issues.push({ kind, message, count });

  add('docMissingFile', 'Dokumenty bez uloženého souboru', docs.filter((d) => !files.has(d.fileId)).length);
  const referenced = new Set([...docs.map((d) => d.fileId), ...rooms.map((r) => r.photoId).filter(Boolean) as string[]]);
  add('orphanFile', 'Soubory, na které nic neodkazuje', (fileKeys as string[]).filter((k) => !referenced.has(k)).length);
  add('itemRoom', 'Položky s neexistující místností', items.filter((i) => !room(i.roomId)).length);
  add('itemCat', 'Položky s neexistující kategorií', items.filter((i) => !cat(i.categoryId) || !cat(i.subcategoryId)).length);
  add('valItem', 'Ocenění bez položky', vals.filter((v) => !item(v.itemId)).length);
  add('taskItem', 'Úkoly s neexistujícím zařízením', tasks.filter((t) => !item(t.itemId) || !room(t.roomId)).length);
  add('logTask', 'Záznamy údržby bez úkolu', logs.filter((l) => !task(l.taskId)).length);
  add('svcRefs', 'Servisní záznamy s neplatnou vazbou', services.filter((s) => !item(s.itemId) || !contact(s.contactId)).length);
  add('docRefs', 'Dokumenty s neplatnou vazbou', docs.filter((d) => !item(d.itemId) || !task(d.taskId) || !svc(d.serviceId) || !room(d.roomId)).length);
  add('roomParent', 'Místnosti s neexistujícím nadřazeným prostorem', rooms.filter((r) => !room(r.parentId)).length);
  return issues;
}

/** Opraví nalezené nekonzistence bez mazání uživatelských záznamů (pouze odstraní neplatné vazby a osiřelé soubory). */
export async function repairIntegrity(): Promise<void> {
  await db.transaction('rw', [db.rooms, db.categories, db.items, db.documents, db.files, db.tasks, db.taskLogs, db.services, db.contacts, db.valuations], async () => {
    const ids = async (t: 'rooms' | 'categories' | 'items' | 'tasks' | 'services' | 'contacts') => new Set((await db.table(t).toCollection().primaryKeys()) as string[]);
    const [room, cat, item, task, svc, contact] = await Promise.all([ids('rooms'), ids('categories'), ids('items'), ids('tasks'), ids('services'), ids('contacts')]);
    const ok = (s: Set<string>, v?: string | null) => !v || s.has(v);
    await db.items.toCollection().modify((i) => {
      if (!ok(room, i.roomId)) i.roomId = null;
      if (!ok(cat, i.categoryId)) i.categoryId = null;
      if (!ok(cat, i.subcategoryId)) i.subcategoryId = null;
    });
    await db.rooms.toCollection().modify((r) => { if (!ok(room, r.parentId)) r.parentId = null; });
    await db.tasks.toCollection().modify((t) => { if (!ok(item, t.itemId)) t.itemId = null; if (!ok(room, t.roomId)) t.roomId = null; });
    await db.services.toCollection().modify((s) => { if (!ok(item, s.itemId)) s.itemId = null; if (!ok(contact, s.contactId)) s.contactId = null; });
    await db.documents.toCollection().modify((d) => {
      if (!ok(item, d.itemId)) d.itemId = null;
      if (!ok(task, d.taskId)) d.taskId = null;
      if (!ok(svc, d.serviceId)) d.serviceId = null;
      if (!ok(room, d.roomId)) d.roomId = null;
    });
    // Záznamy údržby/ocenění bez rodiče se NEMAŽOU – historie zůstává zachována.
    const files = new Set((await db.files.toCollection().primaryKeys()) as string[]);
    const docs = await db.documents.toArray();
    const missing = docs.filter((d) => !files.has(d.fileId));
    for (const d of missing) await db.documents.update(d.id, { note: `${d.note ?? ''} [soubor chybí]`.trim(), archived: 1 });
    const rooms = await db.rooms.toArray();
    const referenced = new Set([...docs.map((d) => d.fileId), ...rooms.map((r) => r.photoId).filter(Boolean) as string[]]);
    const orphan = [...files].filter((f) => !referenced.has(f));
    await db.files.bulkDelete(orphan);
  });
}
