import Dexie, { type Table } from 'dexie';
import type {
  Activity, BuyerList, Category, MaintenanceArea, Contact, DocumentRecord, Item, MaintenanceTask, Room,
  ServiceRecord, Setting, StoredFile, TaskLog, Valuation,
} from './types';

/**
 * Samostatná databáze aplikace DOMÁCNOST.
 * Název je záměrně jedinečný – nesdílí se s aplikací RODINA ani jinou aplikací.
 */
export const DB_NAME = 'domacnost-db';

/** Aktuální verze schématu – musí odpovídat poslední db.version() níže. */
export const SCHEMA_VERSION = 4;

export const TABLES = [
  'rooms', 'categories', 'items', 'valuations', 'tasks', 'taskLogs',
  'services', 'contacts', 'documents', 'files', 'activity', 'settings', 'buyerLists', 'areas',
] as const;
export type TableName = (typeof TABLES)[number];

export class DomacnostDB extends Dexie {
  rooms!: Table<Room, string>;
  categories!: Table<Category, string>;
  items!: Table<Item, string>;
  valuations!: Table<Valuation, string>;
  tasks!: Table<MaintenanceTask, string>;
  taskLogs!: Table<TaskLog, string>;
  services!: Table<ServiceRecord, string>;
  contacts!: Table<Contact, string>;
  documents!: Table<DocumentRecord, string>;
  files!: Table<StoredFile, string>;
  activity!: Table<Activity, string>;
  settings!: Table<Setting, string>;
  buyerLists!: Table<BuyerList, string>;
  areas!: Table<MaintenanceArea, string>;

  constructor(name = DB_NAME) {
    super(name);

    // ── Verze 1 ─────────────────────────────────────────────
    // Indexují se pouze pole používaná ve where()/orderBy().
    this.version(1).stores({
      rooms: 'id, parentId, archived, order',
      categories: 'id, parentId, archived, order',
      items: 'id, name, categoryId, subcategoryId, roomId, archived, purchaseDate, updatedAt',
      valuations: 'id, itemId, date, type, [itemId+type]',
      tasks: 'id, itemId, roomId, categoryId, nextDue, status, archived, assignee',
      taskLogs: 'id, taskId, date',
      services: 'id, itemId, contactId, date, type, archived, nextServiceDate',
      contacts: 'id, name, archived',
      documents: 'id, category, fileId, itemId, taskId, taskLogId, serviceId, roomId, archived, date',
      files: 'id',
      activity: 'id, at, entity, entityId',
      settings: 'key',
    });

    // ── Verze 2: soupisy vybavení pro kupce ─────────────────
    // Jen přidává novou tabulku, stávající data se nemění.
    this.version(2).stores({ buyerLists: 'id, archived, updatedAt' });

    // ── Verze 3: oblasti údržby (Dům, Zahrada, Wellness…) ────
    // Přidává tabulku a index; úkoly se nemění (zařazení probíhá až po spuštění, jen u nezařazených).
    this.version(3).stores({
      areas: 'id, parentId, archived, order',
      tasks: 'id, itemId, roomId, categoryId, areaId, nextDue, status, archived, assignee',
    });

    // ── Verze 4: kontakty a dokumenty u oblastí, firma u úkolů a zařízení ──
    // Jen nové indexy; data se doplňují až po spuštění a pouze do prázdných polí.
    this.version(4).stores({
      tasks: 'id, itemId, roomId, categoryId, areaId, contactId, nextDue, status, archived, assignee',
      documents: 'id, category, fileId, itemId, taskId, taskLogId, serviceId, roomId, areaId, archived, date',
      areas: 'id, parentId, contactId, archived, order',
    });

    // ── Budoucí migrace ─────────────────────────────────────
    // Nová verze se přidává VŽDY jako další volání this.version(n+1)
    // se změněným schématem a případnou funkcí .upgrade(tx => ...).
    // Stávající data se nikdy nemažou; upgrade je pouze transformuje.
    // Příklad:
    // this.version(2).stores({ items: '..., newIndex' }).upgrade(async tx => {
    //   await tx.table('items').toCollection().modify(i => { i.newField ??= null; });
    // });
  }
}

export const db = new DomacnostDB();

// Jiná záložka s novější verzí aplikace požaduje upgrade – zavřeme spojení, aby
// migrace mohla proběhnout, a uživateli nabídneme obnovení stránky.
db.on('versionchange', () => {
  db.close();
  window.dispatchEvent(new CustomEvent('domacnost:versionchange'));
  return false;
});
