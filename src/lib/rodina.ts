// Import dat z aplikace RODINA (export „rodina-domacnost-export“ ze stránky Inventář → Export pro DOMÁCNOST).
// Import je doplňující: nic nemaže ani nepřepisuje. Již importované záznamy se podle mapy
// identifikátorů (settings „rodinaImportMap“) při opakovaném importu přeskočí.
import { initServiceLinks } from './service';
import { initSeasons } from './seasons';
import type { SeasonKey } from '../db/types';
import JSZip from 'jszip';
import { db } from '../db/db';
import type {
  Category, Contact, DocCategory, DocumentRecord, Frequency, IntervalUnit, Item, ItemCondition, MaintenanceTask,
  Room, ServiceRecord, ServiceType, StoredFile, TaskLog, Valuation,
} from '../db/types';
import { sha256Hex } from './files';
import { norm, nowIso, today, uid } from './format';
import { ensureAreaPath, autoAssignAreas } from './areas';
import { ICONS } from './icons';

export const RODINA_FORMAT = 'rodina-domacnost-export';

// ── Typy exportu RODINY ──
export interface RAsset {
  id: string; name: string; assetClass: string; limited: boolean; isInventory: boolean; isActive: boolean;
  subcategory?: string | null; description?: string | null; manufacturer?: string | null; model?: string | null; serialNumber?: string | null;
  purchaseDate?: string | null; purchasePrice?: number | null; currentValue?: number | null; value?: number | null; manualValue?: number | null;
  replacementCost?: number | null; currency?: string; depreciationRate?: number | null; residualPct?: number | null; condition?: string | null;
  warrantyUntil?: string | null; insured?: boolean; location?: string | null; roomId?: string | null; note?: string | null; disposedAt?: string | null;
  valuations?: { date: string | null; value: number | null; source?: string | null }[];
}
interface RRoom { id: string; name: string; floorId: string }
interface RFloor { id: string; name: string; level: number }
interface RService { id: string; assetId: string; date: string | null; description: string; cost: number | null; supplierId: string | null; nextServiceDate: string | null }
interface RSupplier { id: string; name: string; trade?: string | null; contactPerson?: string | null; phone?: string | null; email?: string | null; web?: string | null; ico?: string | null; rating?: number | null; note?: string | null }
interface RContract { id: string; name: string; supplierId: string | null; assetId: string | null; startDate: string | null; endDate: string | null; price: number | null; frequency: string | null; note: string | null }
interface RArea { id: string; name: string; parentId: string | null; model: string | null; warrantyUntil: string | null; note: string | null; assetId: string | null; color?: string; icon?: string | null; sortOrder?: number }
interface RCompletion { id: string; date: string | null; cost: number | null; note: string | null; doneBy: string | null }
interface RTask {
  id: string; title: string; description: string | null; area: string; areaId: string | null; assetId: string | null; assignee: string | null;
  dueDate: string | null; priority: string; status: string; recurrence: string; recurrenceStep: number; estimatedCost: number | null;
  supplierId: string | null; fixedDates: string[]; seasonFrom: number | null; seasonTo: number | null; routine: boolean; checklists: string[];
  lastDone: string | null; note: string | null; completions: RCompletion[];
}
interface RFile { id: string; name: string; mime: string; size: number; sha256: string; kind: string; assetId: string | null; serviceRecordId: string | null; date: string | null }

export interface RodinaExport {
  format: string; formatVersion: number; exportedAt: string;
  includes: { inventory: boolean; household: boolean; assets: boolean; moneyHidden: boolean };
  floors: RFloor[]; rooms: RRoom[]; assets: RAsset[]; serviceRecords: RService[]; suppliers: RSupplier[];
  contracts: RContract[]; areas: RArea[]; tasks: RTask[]; files: RFile[];
}

export interface ParsedRodina { data: RodinaExport; blobs: Map<string, Blob>; checksumMismatch: string[] }

export class RodinaImportError extends Error {}

export async function parseRodinaZip(file: Blob): Promise<ParsedRodina> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new RodinaImportError('Soubor není platný ZIP archiv.'); }
  const entry = zip.file('export.json');
  if (!entry) {
    if (zip.file('manifest.json')) throw new RodinaImportError('Toto je záloha, ne export pro DOMÁCNOST. V RODINĚ použijte Inventář → Export pro DOMÁCNOST.');
    throw new RodinaImportError('V archivu chybí export.json – nejde o export z aplikace RODINA.');
  }
  let data: RodinaExport;
  try { data = JSON.parse(await entry.async('string')); } catch { throw new RodinaImportError('Soubor export.json je poškozený.'); }
  if (data.format !== RODINA_FORMAT) throw new RodinaImportError('Neznámý formát exportu.');
  if (data.formatVersion > 1) throw new RodinaImportError('Export pochází z novější verze RODINY. Aktualizujte aplikaci DOMÁCNOST.');
  for (const k of ['floors', 'rooms', 'assets', 'serviceRecords', 'suppliers', 'contracts', 'areas', 'tasks', 'files'] as const) data[k] ??= [] as never;
  const blobs = new Map<string, Blob>();
  const checksumMismatch: string[] = [];
  for (const f of data.files) {
    const e = zip.file(`files/${f.id}`);
    if (!e) continue;
    const buf = await e.async('arraybuffer');
    if (f.sha256 && /^[0-9a-f]{64}$/i.test(f.sha256) && (await sha256Hex(buf)) !== f.sha256.toLowerCase()) checksumMismatch.push(f.name);
    blobs.set(f.id, new Blob([buf], { type: f.mime }));
  }
  return { data, blobs, checksumMismatch };
}

// ── Mapování ──

const CLASS_CATEGORY: Record<string, string> = {
  ELECTRONICS: 'Elektronika a IT', SPORTS: 'Sportovní vybavení', FURNITURE: 'Nábytek', APPLIANCE: 'Domácí spotřebiče',
  HOME_TECH: 'Zabezpečení a chytrá domácnost', LIGHTING: 'Osvětlení', GARDEN: 'Zahradní technika', WELLNESS: 'Bazén a bazénová technologie',
  DECOR: 'Dekorace', VALUABLES: 'Ostatní', REAL_ESTATE: 'Ostatní', VEHICLE: 'Ostatní', INVESTMENT: 'Ostatní', BUSINESS: 'Ostatní', OTHER: 'Ostatní',
};

const KEYWORD_CATEGORY: [RegExp, string][] = [
  [/virivk|whirlpool|jacuzzi|spa\b/, 'Vířivka'],
  [/saun/, 'Sauna'],
  [/bazen|filtrac|pool/, 'Bazén a bazénová technologie'],
  [/rekuper|lossnay|vzduchotech|vetrani/, 'Vzduchotechnika a rekuperace'],
  [/tepeln|cerpadl|kotel|klimatiz|podlahov|topen|ohrev vody|bojler/, 'Vytápění a chlazení'],
  [/pergol|markyz|zahradni nabytek|terasa/, 'Pergola a venkovní vybavení'],
  [/zavlah|sekack|trimr|kosack|travnik/, 'Zahradní technika'],
  [/elektroinst|rozvadec|jistic|fotovolt|revize elektro/, 'Elektroinstalace'],
  [/hue\b|osvetl|lamp|svetl/, 'Osvětlení'],
  [/alarm|kamer|zabezpec|zamek|chytr/, 'Zabezpečení a chytrá domácnost'],
];

const TASKAREA_CATEGORY: Record<string, string | undefined> = {
  POOL: 'Bazén a bazénová technologie', GARDEN: 'Zahradní technika', HOME_TECH: 'Zabezpečení a chytrá domácnost',
};

export function categoryFor(name: string, assetClass?: string, extra = ''): string {
  const n = norm(`${name} ${extra}`);
  for (const [re, cat] of KEYWORD_CATEGORY) if (re.test(n)) return cat;
  return CLASS_CATEGORY[assetClass ?? ''] ?? 'Ostatní';
}

const CONDITION: Record<string, ItemCondition> = { NEW: 'new', GOOD: 'good', WORN: 'fair' };

export function mapRecurrence(rec: string, step: number): { frequency: Frequency; customInterval?: number; customUnit?: IntervalUnit } {
  const s = Math.max(1, step || 1);
  const base: Record<string, [Frequency, IntervalUnit, number]> = {
    NONE: ['once', 'days', 0], DAILY: ['daily', 'days', 1], WEEKLY: ['weekly', 'weeks', 1], MONTHLY: ['monthly', 'months', 1],
    QUARTERLY: ['quarterly', 'months', 3], HALF_YEARLY: ['halfyearly', 'months', 6], YEARLY: ['yearly', 'years', 1],
  };
  const [f, unit, mult] = base[rec] ?? ['once', 'days', 0];
  if (f === 'once' || s === 1) return { frequency: f };
  return { frequency: 'custom', customInterval: s * mult, customUnit: unit };
}

export function serviceTypeFor(desc: string): ServiceType {
  const n = norm(desc);
  if (/reviz/.test(n)) return 'revision';
  if (/oprav|porouch|poruch|zavad|vymena vadn|reklamac|nefung/.test(n)) return 'repair';
  if (/prohlid|kontrol|servis/.test(n)) return 'inspection';
  return 'maintenance';
}

function fileCategory(f: RFile): DocCategory {
  const img = f.mime.startsWith('image/');
  if (f.kind === 'INVOICE') return 'invoice';
  if (f.kind === 'MANUAL') return 'manual';
  if (f.serviceRecordId && !img) return 'service';
  if (img) return 'photo';
  return 'other';
}

const MONTHS = ['', 'leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const PRIORITY: Record<string, string> = { HIGH: 'vysoká', URGENT: 'naléhavá' };
const CHECKLIST: Record<string, string> = { WINTER: 'zazimování', SPRING: 'jarní zprovoznění' };
const CHECK_KEY: Record<string, SeasonKey> = { WINTER: 'winter', SPRING: 'spring' };
const seasonFields = (t: { checklists?: string[]; seasonFrom: number | null; seasonTo: number | null; fixedDates?: string[] }) => ({
  checklists: (t.checklists ?? []).map((c) => CHECK_KEY[c]).filter(Boolean), checklistAuto: false,
  seasonFrom: t.seasonFrom && t.seasonTo ? t.seasonFrom : null, seasonTo: t.seasonFrom && t.seasonTo ? t.seasonTo : null,
  fixedDates: (t.fixedDates ?? []).filter((x) => /^\d{2}-\d{2}$/.test(x)),
});

// ── Náhled a import ──

export type ImportMap = Record<string, string>;

export interface ImportPlanAsset { asset: RAsset; selectedByDefault: boolean; matchItemId?: string; matchName?: string; alreadyImported: boolean }

export interface ImportPreview {
  assets: ImportPlanAsset[];
  counts: { rooms: number; tasks: number; completions: number; services: number; suppliers: number; files: number; areas: number };
  already: number;
}

const HOUSEHOLD_CLASSES = new Set(['ELECTRONICS', 'SPORTS', 'FURNITURE', 'APPLIANCE', 'HOME_TECH', 'LIGHTING', 'GARDEN', 'WELLNESS', 'DECOR', 'OTHER']);

export async function loadImportMap(): Promise<ImportMap> {
  return ((await db.settings.get('rodinaImportMap'))?.value as ImportMap) ?? {};
}

export async function previewRodina(p: ParsedRodina): Promise<ImportPreview> {
  const map = await loadImportMap();
  const items = (await db.items.toArray()).filter((i) => !i.archived);
  const byName = new Map(items.map((i) => [norm(i.name), i]));
  const assets: ImportPlanAsset[] = p.data.assets.map((a) => {
    const match = byName.get(norm(a.name));
    const alreadyImported = !!map[a.id];
    return {
      asset: a,
      alreadyImported,
      matchItemId: alreadyImported ? undefined : match?.id,
      matchName: alreadyImported ? undefined : match?.name,
      selectedByDefault: !alreadyImported && !a.limited && a.isActive !== false && (a.isInventory || HOUSEHOLD_CLASSES.has(a.assetClass)),
    };
  });
  const d = p.data;
  return {
    assets,
    counts: {
      rooms: d.rooms.length, tasks: d.tasks.length, completions: d.tasks.reduce((s, t) => s + t.completions.length, 0),
      services: d.serviceRecords.length, suppliers: d.suppliers.length, files: p.blobs.size, areas: d.areas.length,
    },
    already: Object.keys(map).length,
  };
}

export interface ImportOptions {
  selectedAssetIds: Set<string>;
  mergeByName: boolean;
  includeTasks: boolean;
  includeServices: boolean;
  includeFiles: boolean;
}

export interface ImportResult { items: number; merged: number; rooms: number; categories: number; tasks: number; logs: number; services: number; contacts: number; files: number; skipped: number }

export async function importRodina(p: ParsedRodina, opt: ImportOptions): Promise<ImportResult> {
  const d = p.data;
  const res: ImportResult = { items: 0, merged: 0, rooms: 0, categories: 0, tasks: 0, logs: 0, services: 0, contacts: 0, files: 0, skipped: 0 };
  const ts = nowIso();
  const importNote = `Převzato z aplikace RODINA (${new Date(d.exportedAt).toLocaleDateString('cs-CZ')})`;

  // Předpočítat kontrolní součty souborů mimo transakci (async crypto nesmí běžet uvnitř Dexie transakce).
  const fileSha = new Map<string, string>();
  if (opt.includeFiles) for (const [id, b] of p.blobs) fileSha.set(id, await sha256Hex(b));

  await db.transaction('rw', [db.areas, db.rooms, db.categories, db.items, db.valuations, db.tasks, db.taskLogs, db.services, db.contacts, db.documents, db.files, db.activity, db.settings], async () => {
    const map: ImportMap = ((await db.settings.get('rodinaImportMap'))?.value as ImportMap) ?? {};
    const mapped = (rid?: string | null) => (rid ? map[rid] : undefined);

    // Kategorie
    const cats = await db.categories.toArray();
    const catOrder = cats.length;
    const getCategory = async (name: string): Promise<string> => {
      const found = cats.find((c) => !c.parentId && !c.archived && norm(c.name) === norm(name));
      if (found) return found.id;
      const c: Category = { id: uid(), name, color: '#8e8e93', icon: 'package', parentId: null, order: catOrder + res.categories, createdAt: ts, updatedAt: ts, archived: 0 };
      await db.categories.add(c); cats.push(c); res.categories++;
      return c.id;
    };
    const getSubcategory = async (parentId: string, name: string): Promise<string> => {
      const found = cats.find((c) => c.parentId === parentId && !c.archived && norm(c.name) === norm(name));
      if (found) return found.id;
      const parent = cats.find((c) => c.id === parentId)!;
      const c: Category = { id: uid(), name, color: parent.color, icon: parent.icon, parentId, order: cats.filter((x) => x.parentId === parentId).length, createdAt: ts, updatedAt: ts, archived: 0 };
      await db.categories.add(c); cats.push(c); res.categories++;
      return c.id;
    };

    // Místnosti
    const rooms = await db.rooms.toArray();
    const floorName = new Map(d.floors.map((f) => [f.id, f.name]));
    const dupNames = new Set(d.rooms.filter((r, i, a) => a.findIndex((x) => norm(x.name) === norm(r.name)) !== i).map((r) => norm(r.name)));
    const roomFor = async (rid?: string | null): Promise<string | null> => {
      if (!rid) return null;
      if (map[rid]) return map[rid];
      const r = d.rooms.find((x) => x.id === rid);
      if (!r) return null;
      const name = dupNames.has(norm(r.name)) ? `${r.name} (${floorName.get(r.floorId) ?? ''})` : r.name;
      const existing = rooms.find((x) => !x.archived && norm(x.name) === norm(name));
      if (existing) { map[rid] = existing.id; return existing.id; }
      const room: Room = { id: uid(), name, icon: 'home', color: '#007aff', parentId: null, note: floorName.get(r.floorId) ? `Podlaží: ${floorName.get(r.floorId)}` : undefined, order: rooms.length, createdAt: ts, updatedAt: ts, archived: 0 };
      await db.rooms.add(room); rooms.push(room); res.rooms++;
      map[rid] = room.id;
      return room.id;
    };

    // Položky inventáře
    const items = await db.items.toArray();
    const itemsByName = new Map(items.filter((i) => !i.archived).map((i) => [norm(i.name), i]));
    for (const a of d.assets) {
      if (a.limited || !opt.selectedAssetIds.has(a.id)) continue;
      if (map[a.id]) { res.skipped++; continue; }
      const catName = categoryFor(a.name, a.assetClass, a.subcategory ?? '');
      const categoryId = await getCategory(catName);
      const subcategoryId = a.subcategory && norm(a.subcategory) !== norm(catName) ? await getSubcategory(categoryId, a.subcategory) : null;
      const roomId = await roomFor(a.roomId);
      const market = a.manualValue ?? a.value ?? a.currentValue ?? null;
      const custom = [
        a.insured ? { key: 'Pojištěno', value: 'ano' } : null,
        a.depreciationRate != null ? { key: 'Roční opotřebení (RODINA)', value: `${Math.round(a.depreciationRate * 100)} %` } : null,
        a.currency && a.currency !== 'CZK' ? { key: 'Měna', value: a.currency } : null,
        a.disposedAt ? { key: 'Vyřazeno', value: a.disposedAt } : null,
      ].filter(Boolean) as { key: string; value: string }[];
      const note = [a.description, a.note].filter(Boolean).join('\n\n') || undefined;
      const fields: Partial<Item> = {
        brand: a.manufacturer ?? undefined, model: a.model ?? undefined, serialNumber: a.serialNumber ?? undefined,
        categoryId, subcategoryId, roomId, location: a.location ?? undefined, purchaseDate: a.purchaseDate ?? undefined,
        purchasePrice: a.purchasePrice ?? null, marketValue: market, replacementValue: a.replacementCost ?? null,
        lastValuationDate: market != null ? today() : undefined, warrantyTo: a.warrantyUntil ?? undefined,
        condition: a.isActive === false ? 'disposed' : a.condition ? CONDITION[a.condition] : undefined, note,
      };
      const match = opt.mergeByName ? itemsByName.get(norm(a.name)) : undefined;
      let itemId: string;
      if (match && !Object.values(map).includes(match.id)) {
        // Sloučení: doplní se jen prázdná pole, nic se nepřepisuje.
        const patch: Partial<Item> = { updatedAt: ts };
        for (const [k, v] of Object.entries(fields) as [keyof Item, unknown][]) {
          const cur = match[k];
          if ((cur === undefined || cur === null || cur === '') && v !== undefined && v !== null && v !== '') (patch as Record<string, unknown>)[k] = v;
        }
        const existingKeys = new Set((match.customFields ?? []).map((c) => norm(c.key)));
        if (custom.some((c) => !existingKeys.has(norm(c.key)))) patch.customFields = [...(match.customFields ?? []), ...custom.filter((c) => !existingKeys.has(norm(c.key)))];
        if (note && match.note && !match.note.includes(note)) patch.note = `${match.note}\n\n${note}`;
        await db.items.update(match.id, patch);
        itemId = match.id; res.merged++;
      } else {
        itemId = uid();
        const item: Item = { id: itemId, name: a.name, ...fields, customFields: custom, createdAt: ts, updatedAt: ts, archived: a.isActive === false ? 1 : 0 } as Item;
        await db.items.add(item); res.items++;
      }
      map[a.id] = itemId;

      // Historie ocenění
      const vals: Valuation[] = [];
      if (a.purchasePrice != null) vals.push({ id: uid(), itemId, type: 'purchase', value: a.purchasePrice, date: a.purchaseDate || today(), note: importNote, createdAt: ts });
      for (const v of a.valuations ?? []) if (v.value != null && v.date) vals.push({ id: uid(), itemId, type: 'market', value: v.value, date: v.date, note: v.source ? `${v.source} (RODINA)` : 'Ocenění z RODINY', createdAt: ts });
      if (market != null) vals.push({ id: uid(), itemId, type: 'market', value: market, date: today(), note: a.manualValue != null ? 'Ruční odhad převzatý z RODINY' : 'Odhad podle stáří a stavu převzatý z RODINY', createdAt: ts });
      if (a.replacementCost != null) vals.push({ id: uid(), itemId, type: 'replacement', value: a.replacementCost, date: today(), note: importNote, createdAt: ts });
      if (vals.length) await db.valuations.bulkAdd(vals);
    }

    // Oblasti a zařízení údržby → položka (pokud odpovídá majetku nebo jde o zařízení) nebo text oblasti
    const areaById = new Map(d.areas.map((a) => [a.id, a]));
    const areaPath = (id: string | null): string => {
      const parts: string[] = []; let cur = id ? areaById.get(id) : undefined; let g = 0;
      while (cur && g++ < 10) { parts.unshift(cur.name); cur = cur.parentId ? areaById.get(cur.parentId) : undefined; }
      return parts.join(' › ');
    };
    const areaItem = async (areaId: string | null): Promise<string | undefined> => {
      if (!areaId) return undefined;
      const area = areaById.get(areaId);
      if (!area) return undefined;
      if (area.assetId && mapped(area.assetId)) return mapped(area.assetId);
      if (map[`area:${area.id}`]) return map[`area:${area.id}`];
      if (!opt.includeTasks) return undefined;
      // Zařízení = podřízená oblast nebo oblast s modelem/zárukou.
      if (!area.parentId && !area.model && !area.warrantyUntil) return undefined;
      const parent = area.parentId ? areaById.get(area.parentId) : undefined;
      const match = opt.mergeByName ? itemsByName.get(norm(area.name)) : undefined;
      if (match) { map[`area:${area.id}`] = match.id; return match.id; }
      const catId = await getCategory(categoryFor(area.name, undefined, parent?.name ?? ''));
      const item: Item = {
        id: uid(), name: area.name, model: area.model ?? undefined, warrantyTo: area.warrantyUntil ?? undefined, categoryId: catId,
        note: [area.note, parent ? `Oblast: ${parent.name}` : null].filter(Boolean).join('\n') || undefined, customFields: [],
        createdAt: ts, updatedAt: ts, archived: 0,
      };
      await db.items.add(item); itemsByName.set(norm(item.name), item); res.items++;
      map[`area:${area.id}`] = item.id;
      return item.id;
    };

    // Servisní firmy
    const contacts = await db.contacts.toArray();
    const contactFor = async (sid?: string | null): Promise<string | null> => {
      if (!sid) return null;
      if (map[sid]) return map[sid];
      const s = d.suppliers.find((x) => x.id === sid);
      if (!s) return null;
      const existing = contacts.find((c) => !c.archived && norm(c.name) === norm(s.name));
      if (existing) { map[sid] = existing.id; return existing.id; }
      const contractLines = d.contracts.filter((c) => c.supplierId === sid).map((c) =>
        `Smlouva: ${c.name}${c.startDate ? `, od ${c.startDate}` : ''}${c.endDate ? ` do ${c.endDate}` : ''}${c.price != null ? `, ${c.price} Kč` : ''}${c.note ? ` – ${c.note}` : ''}`);
      const c: Contact = {
        id: uid(), name: s.name, type: 'service', specialization: s.trade ?? undefined, person: s.contactPerson ?? undefined, phone: s.phone ?? undefined,
        email: s.email ?? undefined, web: s.web ?? undefined,
        note: [s.note, s.ico ? `IČO: ${s.ico}` : null, s.rating ? `Hodnocení: ${'★'.repeat(s.rating)}` : null, ...contractLines].filter(Boolean).join('\n') || undefined,
        createdAt: ts, updatedAt: ts, archived: 0,
      };
      await db.contacts.add(c); contacts.push(c); res.contacts++;
      map[sid] = c.id;
      return c.id;
    };
    if (opt.includeServices || opt.includeTasks) for (const s of d.suppliers) await contactFor(s.id);

    // Oblasti údržby – stejný strom jako v RODINĚ (Dům › Tepelné čerpadlo, Wellness › Vířivka…)
    const areaCache = await db.areas.toArray();
    const rodinaArea = async (areaId: string | null): Promise<string | undefined> => {
      if (!areaId || !areaById.get(areaId)) return undefined;
      const chain: RArea[] = []; let cur = areaById.get(areaId); let g = 0;
      while (cur && g++ < 10) { chain.unshift(cur); cur = cur.parentId ? areaById.get(cur.parentId) : undefined; }
      const two = chain.length > 2 ? [chain[0], chain[chain.length - 1]] : chain; // DOMÁCNOST má 2 úrovně
      let id: string | undefined;
      for (let i = 0; i < two.length; i++) {
        const a = two[i];
        id = await ensureAreaPath(two.slice(0, i + 1).map((x) => x.name), areaCache, { color: a.color, icon: a.icon && ICONS[a.icon] ? a.icon : undefined });
      }
      return id;
    };
    if (opt.includeTasks) for (const a of d.areas) await rodinaArea(a.id);

    // Úkoly údržby
    if (opt.includeTasks) {
      for (const t of d.tasks) {
        if (map[t.id]) {
          // dříve importovaný úkol: doplnit oblast z RODINY, pokud ji uživatel ručně nenastavil
          const ex = await db.tasks.get(map[t.id]);
          const aid = await rodinaArea(t.areaId);
          if (ex && aid && (ex.areaId === undefined || ex.areaAuto) && ex.areaId !== aid) await db.tasks.update(ex.id, { areaId: aid, areaAuto: false });
          const cid = await contactFor(t.supplierId);
          if (ex && cid && !ex.contactId) await db.tasks.update(ex.id, { contactId: cid, ...(ex.performer === undefined || ex.performerAuto ? { performer: 'firm' as const, performerAuto: false } : {}) });
          if (ex) {
            const sf = seasonFields(t);
            const upd: Partial<MaintenanceTask> = {};
            if (ex.checklists === undefined || (ex.checklistAuto && sf.checklists.length)) { upd.checklists = sf.checklists; upd.checklistAuto = false; }
            if (ex.seasonFrom === undefined || (ex.seasonFrom === null && sf.seasonFrom)) { upd.seasonFrom = sf.seasonFrom; upd.seasonTo = sf.seasonTo; }
            if (ex.fixedDates === undefined || (!ex.fixedDates.length && sf.fixedDates.length)) upd.fixedDates = sf.fixedDates;
            if (Object.keys(upd).length) await db.tasks.update(ex.id, upd);
          }
          res.skipped++; continue;
        }
        const itemId = mapped(t.assetId) ?? (await areaItem(t.areaId)) ?? null;
        const item = itemId ? await db.items.get(itemId) : undefined;
        const unmappedAsset = t.assetId && !mapped(t.assetId) ? d.assets.find((a) => a.id === t.assetId)?.name : undefined;
        const rec = mapRecurrence(t.recurrence, t.recurrenceStep);
        let { frequency } = rec;
        if (t.fixedDates?.length === 1 && frequency === 'once') frequency = 'yearly';
        const notes = [
          t.note,
          PRIORITY[t.priority] ? `Priorita: ${PRIORITY[t.priority]}` : null,
          t.fixedDates?.length ? `Pevné termíny v roce: ${t.fixedDates.map((x) => { const [m, dd] = x.split('-'); return `${Number(dd)}. ${Number(m)}.`; }).join(', ')}` : null,
          t.seasonFrom && t.seasonTo ? `Sezóna: ${MONTHS[t.seasonFrom]} – ${MONTHS[t.seasonTo]}` : null,
          t.routine ? 'Běžná péče (v RODINĚ bez připomínek)' : null,
          t.checklists?.length ? `Sezónní checklist: ${t.checklists.map((c) => CHECKLIST[c] ?? c).join(', ')}` : null,
          t.supplierId ? `Dodavatel: ${d.suppliers.find((s) => s.id === t.supplierId)?.name ?? ''}` : null,
          importNote,
        ].filter(Boolean).join('\n');
        const catName = TASKAREA_CATEGORY[t.area];
        const lastCost = [...t.completions].reverse().find((c) => c.cost != null)?.cost ?? null;
        const task: MaintenanceTask = {
          id: uid(), title: t.title, description: t.description ?? undefined, itemId,
          area: itemId ? undefined : (areaPath(t.areaId) || unmappedAsset || undefined),
          areaId: (await rodinaArea(t.areaId)) ?? undefined, areaAuto: false,
          ...seasonFields(t),
          ...(t.supplierId ? { contactId: await contactFor(t.supplierId), performer: 'firm' as const, performerAuto: false } : {}),
          roomId: item?.roomId ?? null, categoryId: catName ? await getCategory(catName) : item?.categoryId ?? null,
          frequency, customInterval: rec.customInterval, customUnit: rec.customUnit,
          lastDone: t.lastDone ?? undefined, nextDue: t.status === 'DONE' && frequency === 'once' ? undefined : t.dueDate ?? undefined,
          assignee: t.assignee ?? undefined, estimatedCost: t.estimatedCost, actualCost: lastCost,
          status: t.status === 'CANCELLED' ? 'paused' : t.status === 'DONE' && frequency === 'once' ? 'done' : 'active',
          notes, createdAt: ts, updatedAt: ts, archived: t.status === 'CANCELLED' ? 1 : 0,
        };
        await db.tasks.add(task); res.tasks++;
        map[t.id] = task.id;
        const logs: TaskLog[] = t.completions.filter((c) => c.date && !map[c.id]).map((c) => {
          const l: TaskLog = { id: uid(), taskId: task.id, date: c.date!, activity: t.title, cost: c.cost, note: c.note ?? undefined, person: c.doneBy ?? undefined, createdAt: ts };
          map[c.id] = l.id;
          return l;
        });
        if (logs.length) { await db.taskLogs.bulkAdd(logs); res.logs += logs.length; }
      }
    }

    // Servisní záznamy
    if (opt.includeServices) {
      for (const s of d.serviceRecords) {
        if (map[s.id]) { res.skipped++; continue; }
        const itemId = mapped(s.assetId);
        if (!itemId || !s.date) continue; // zařízení nebylo vybráno k importu
        const rec: ServiceRecord = {
          id: uid(), date: s.date, itemId, type: serviceTypeFor(s.description), contactId: await contactFor(s.supplierId),
          repair: s.description, cost: s.cost, nextServiceDate: s.nextServiceDate ?? undefined, note: importNote,
          createdAt: ts, updatedAt: ts, archived: 0,
        };
        await db.services.add(rec); res.services++;
        map[s.id] = rec.id;
      }
    }

    // Soubory (fotografie, faktury, návody, servisní protokoly)
    if (opt.includeFiles) {
      for (const f of d.files) {
        if (map[f.id]) continue;
        const blob = p.blobs.get(f.id);
        if (!blob) continue;
        const itemId = f.assetId ? mapped(f.assetId) : f.serviceRecordId ? (d.serviceRecords.find((s) => s.id === f.serviceRecordId) ? mapped(d.serviceRecords.find((s) => s.id === f.serviceRecordId)!.assetId) : undefined) : undefined;
        const serviceId = f.serviceRecordId ? mapped(f.serviceRecordId) : undefined;
        if (!itemId && !serviceId) continue;
        const stored: StoredFile = { id: uid(), blob, name: f.name, mime: f.mime, size: blob.size, sha256: fileSha.get(f.id), createdAt: ts };
        const doc: DocumentRecord = {
          id: uid(), name: f.name.replace(/\.[^.]+$/, ''), category: fileCategory(f), fileId: stored.id, mime: f.mime, size: blob.size,
          date: f.date ?? today(), note: importNote, itemId: itemId ?? null, serviceId: serviceId ?? null,
          taskId: null, taskLogId: null, roomId: null, createdAt: ts, updatedAt: ts, archived: 0,
        };
        await db.files.add(stored); await db.documents.add(doc); res.files++;
        map[f.id] = doc.id;
        if (doc.category === 'photo' && itemId) {
          const it = await db.items.get(itemId);
          if (it && !it.coverPhotoId) await db.items.update(itemId, { coverPhotoId: doc.id });
        }
      }
    }

    await db.settings.put({ key: 'rodinaImportMap', value: map });
    await db.settings.put({ key: 'rodinaImportAt', value: ts });
    await db.activity.add({ id: uid(), at: ts, entity: 'item', text: `Import z RODINY: ${res.items} nových a ${res.merged} sloučených položek, ${res.tasks} úkolů, ${res.services} servisních záznamů, ${res.files} souborů` });
  });
  await autoAssignAreas();
  await initServiceLinks();
  await initSeasons();
  return res;
}
