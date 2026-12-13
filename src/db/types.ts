// Datový model aplikace DOMÁCNOST.
// Všechny identifikátory jsou řetězce (UUID), datumy ve formátu ISO "YYYY-MM-DD",
// časová razítka ISO 8601. Peněžní částky v Kč (number).

export type ID = string;

export interface BaseRecord {
  id: ID;
  createdAt: string;
  updatedAt: string;
  /** Archivované záznamy se nezobrazují v běžných přehledech, ale zachovávají historii. */
  archived?: 0 | 1;
}

export interface Room extends BaseRecord {
  name: string;
  parentId?: ID | null;
  icon?: string;
  color?: string;
  photoId?: ID | null; // odkaz do tabulky files
  note?: string;
  order: number;
  /** Servisní firma pro celou oblast (např. Wellness › Vířivka → bazénová firma). */
  contactId?: ID | null;
}

export interface Category extends BaseRecord {
  name: string;
  parentId?: ID | null; // podkategorie
  color: string;
  icon: string;
  order: number;
}

export interface CustomField {
  key: string;
  value: string;
}

export type ItemCondition = 'new' | 'excellent' | 'good' | 'fair' | 'poor' | 'broken' | 'disposed';

export interface Item extends BaseRecord {
  name: string;
  brand?: string;
  model?: string;
  manufacturerNumber?: string; // výrobní číslo
  serialNumber?: string;
  categoryId?: ID | null;
  subcategoryId?: ID | null;
  roomId?: ID | null;
  location?: string; // přesné umístění
  purchaseDate?: string;
  supplier?: string;
  purchasePrice?: number | null;
  marketValue?: number | null;
  replacementValue?: number | null;
  lastValuationDate?: string;
  warrantyFrom?: string;
  warrantyTo?: string;
  condition?: ItemCondition;
  note?: string;
  coverPhotoId?: ID | null; // dokument (fotografie) použitý jako titulní
  /** Servisní firma, která se o zařízení stará. */
  contactId?: ID | null;
  customFields?: CustomField[];
}

export type ValuationType = 'purchase' | 'market' | 'replacement';

export interface Valuation {
  id: ID;
  itemId: ID;
  date: string;
  type: ValuationType;
  value: number;
  note?: string;
  createdAt: string;
}

export type Frequency =
  | 'once'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'halfyearly'
  | 'yearly'
  | 'custom';

export type IntervalUnit = 'days' | 'weeks' | 'months' | 'years';

export type TaskStatus = 'active' | 'paused' | 'done';

export interface MaintenanceTask extends BaseRecord {
  title: string;
  description?: string;
  itemId?: ID | null; // zařízení
  area?: string; // starší textová oblast (zachováno pro kompatibilitu)
  /** Oblast údržby (Dům › Tepelné čerpadlo, Wellness › Vířivka…). undefined = zatím nezařazeno. */
  areaId?: ID | null;
  /** Oblast přiřazena automaticky (lze přepsat importem z RODINY nebo ručně). */
  areaAuto?: boolean;
  /** Kdo úkol provádí: sám (domácnost) / servisní firma. Úkoly firmy se zobrazují i v Servisu. */
  performer?: 'self' | 'firm';
  /** Konkrétní firma; když chybí, převezme se ze zařízení nebo oblasti. */
  contactId?: ID | null;
  /** Úkol provádějící firma byl určen automaticky (podle názvu). */
  performerAuto?: boolean;
  /** Sezónní checklisty: zazimování / jarní zprovoznění. undefined = zatím neurčeno. */
  checklists?: SeasonKey[];
  /** Checklist navržen automaticky podle názvu (lze změnit). */
  checklistAuto?: boolean;
  /** Sezóna úkolu (měsíce 1–12, od–do; může přes Nový rok). Termín mimo sezónu se posune na její začátek. */
  seasonFrom?: number | null;
  seasonTo?: number | null;
  /** Pevné termíny v roce ve tvaru MM-DD (např. 04-01, 10-01). Mají přednost před frekvencí. */
  fixedDates?: string[];
  roomId?: ID | null;
  categoryId?: ID | null;
  frequency: Frequency;
  customInterval?: number;
  customUnit?: IntervalUnit;
  lastDone?: string;
  nextDue?: string;
  assignee?: string;
  estimatedCost?: number | null;
  actualCost?: number | null; // součet nákladů z historie se počítá zvlášť; toto je poslední skutečný náklad
  status: TaskStatus;
  notes?: string;
}

export interface TaskLog {
  id: ID;
  taskId: ID;
  date: string;
  activity: string;
  cost?: number | null;
  note?: string;
  person?: string;
  createdAt: string;
}

export type ServiceType = 'maintenance' | 'revision' | 'inspection' | 'repair';

export interface ServiceRecord extends BaseRecord {
  date: string;
  itemId?: ID | null;
  type: ServiceType;
  contactId?: ID | null; // servisní firma
  taskId?: ID | null; // úkol údržby, ze kterého zásah vznikl
  technician?: string;
  fault?: string;
  repair?: string;
  cost?: number | null;
  repairWarrantyTo?: string;
  nextServiceDate?: string;
  note?: string;
}

export type SeasonKey = 'winter' | 'spring';

export type ContactType = 'service' | 'craftsman' | 'revision' | 'supplier' | 'other';

export interface Contact extends BaseRecord {
  name: string;
  type?: ContactType;
  specialization?: string;
  person?: string;
  phone?: string;
  email?: string;
  web?: string;
  address?: string;
  note?: string;
}

export type DocCategory =
  | 'invoice'
  | 'receipt'
  | 'manual'
  | 'datasheet'
  | 'warranty'
  | 'revision'
  | 'project'
  | 'house'
  | 'service'
  | 'photo'
  | 'other';

export interface DocumentRecord extends BaseRecord {
  name: string;
  category: DocCategory;
  fileId: ID;
  mime: string;
  size: number;
  date?: string;
  note?: string;
  itemId?: ID | null;
  taskId?: ID | null;
  taskLogId?: ID | null;
  serviceId?: ID | null;
  roomId?: ID | null;
  areaId?: ID | null;
}

/** Binární obsah souboru (fotografie / dokument). */
export interface StoredFile {
  id: ID;
  blob: Blob;
  name: string;
  mime: string;
  size: number;
  sha256?: string;
  createdAt: string;
}

export type ActivityEntity = 'item' | 'room' | 'category' | 'task' | 'service' | 'document' | 'contact' | 'backup' | 'valuation' | 'buyer' | 'area';

export interface Activity {
  id: ID;
  at: string;
  entity: ActivityEntity;
  entityId?: ID;
  text: string;
}

export interface Setting {
  key: string;
  value: unknown;
}

/** Řádek soupisu pro kupce – údaje položky zachycené k datu soupisu. */
export interface BuyerLine {
  itemId: ID;
  name: string;
  brand?: string;
  model?: string;
  room?: string;
  category?: string;
  purchaseDate?: string;
  purchasePrice?: number | null;
  marketValue?: number | null;
  replacementValue?: number | null;
  condition?: ItemCondition;
  warrantyTo?: string;
}

/**
 * Soupis vybavení pro budoucího kupce (např. při prodeji domu).
 * Rozsah = vybrané položky + celé místnosti + celé kategorie; řádky jsou snímek k datu snapshotAt.
 */
export interface BuyerList extends BaseRecord {
  name: string;
  buyer?: string;
  askingPrice?: number | null;
  note?: string;
  scope: { itemIds: ID[]; roomIds: ID[]; categoryIds: ID[]; excludedIds?: ID[] };
  lines: BuyerLine[];
  snapshotAt: string;
}

/** Oblast údržby domácnosti (strom – oblast a podoblasti, jako v aplikaci RODINA). */
export interface MaintenanceArea extends BaseRecord {
  name: string;
  parentId?: ID | null;
  color: string;
  icon: string;
  order: number;
  contactId?: ID | null; // servisní firma pro celou oblast
}
