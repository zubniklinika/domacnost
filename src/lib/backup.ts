// Kompletní záloha a obnova databáze DOMÁCNOST do/z ZIP souboru.
// Struktura nešifrované zálohy:
//   manifest.json      – formát, verze aplikace a schématu, datum, počty záznamů, SHA-256 všech souborů
//   data/<tabulka>.json – záznamy jednotlivých tabulek (u tabulky files pouze metadata)
//   files/<id>         – binární obsah fotografií a dokumentů
// Šifrovaná záloha obsahuje manifest.json (bez citlivých dat) a payload.bin = AES-GCM(nešifrovaný ZIP).
import JSZip from 'jszip';
import { db, DB_NAME, SCHEMA_VERSION, TABLES, type TableName } from '../db/db';
import type { StoredFile } from '../db/types';
import { decryptBytes, encryptBytes, type EncryptionParams } from './crypto';
import { downloadBlob, sha256Hex } from './files';
import { nowIso, uid } from './format';
import { DOC_CATEGORY_LABELS } from './labels';

export const BACKUP_FORMAT = 'domacnost-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  app: 'DOMÁCNOST';
  appVersion: string;
  schemaVersion: number;
  dbName: string;
  createdAt: string;
  encrypted: boolean;
  counts: Record<string, number>;
  fileCount: number;
  totalBytes: number;
  checksums?: Record<string, string>;
  encryption?: EncryptionParams;
}

type Progress = (msg: string, ratio?: number) => void;

const DATA_TABLES = TABLES.filter((t) => t !== 'files');

async function buildPlainZip(onProgress?: Progress): Promise<{ zip: JSZip; manifest: BackupManifest }> {
  const zip = new JSZip();
  const counts: Record<string, number> = {};
  const checksums: Record<string, string> = {};
  let totalBytes = 0;

  for (const t of DATA_TABLES) {
    onProgress?.(`Export tabulky ${t}…`);
    const rows = await db.table(t).toArray();
    counts[t] = rows.length;
    const json = JSON.stringify(rows);
    const path = `data/${t}.json`;
    const bytes = new TextEncoder().encode(json);
    zip.file(path, bytes);
    checksums[path] = await sha256Hex(bytes.buffer as ArrayBuffer);
  }

  const fileKeys = (await db.files.toCollection().primaryKeys()) as string[];
  const fileMeta: Omit<StoredFile, 'blob'>[] = [];
  let i = 0;
  for (const id of fileKeys) {
    const f = await db.files.get(id);
    if (!f) continue;
    const { blob, ...meta } = f;
    const buf = await blob.arrayBuffer();
    const path = `files/${id}`;
    zip.file(path, buf);
    checksums[path] = await sha256Hex(buf);
    totalBytes += buf.byteLength;
    fileMeta.push(meta);
    i++;
    if (i % 10 === 0) onProgress?.(`Přílohy ${i}/${fileKeys.length}…`, i / fileKeys.length);
  }
  counts.files = fileMeta.length;
  const fm = new TextEncoder().encode(JSON.stringify(fileMeta));
  zip.file('data/files.json', fm);
  checksums['data/files.json'] = await sha256Hex(fm.buffer as ArrayBuffer);

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, app: 'DOMÁCNOST', appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION, dbName: DB_NAME, createdAt: nowIso(), encrypted: false, counts,
    fileCount: fileMeta.length, totalBytes, checksums,
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  return { zip, manifest };
}

export function backupFileName(encrypted: boolean, d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `domacnost-zaloha-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${encrypted ? '-sifrovano' : ''}.zip`;
}

/** Vytvoří kompletní zálohu. S heslem vrací šifrovanou variantu. */
export async function createBackup(password?: string, onProgress?: Progress): Promise<{ blob: Blob; manifest: BackupManifest; filename: string }> {
  const { zip, manifest } = await buildPlainZip(onProgress);
  onProgress?.('Komprimace…');
  const plain = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  let blob: Blob;
  let outManifest = manifest;
  if (password) {
    onProgress?.('Šifrování…');
    const { payload, params } = await encryptBytes(plain, password);
    outManifest = { ...manifest, encrypted: true, checksums: undefined, encryption: params };
    const outer = new JSZip();
    outer.file('manifest.json', JSON.stringify(outManifest, null, 2));
    outer.file('payload.bin', payload);
    blob = await outer.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' });
  } else {
    blob = new Blob([plain], { type: 'application/zip' });
  }
  const ts = nowIso();
  await db.settings.put({ key: 'lastBackupAt', value: ts });
  await db.activity.add({ id: uid(), at: ts, entity: 'backup', text: `Vytvořena ${password ? 'šifrovaná ' : ''}záloha (${manifest.counts.items ?? 0} položek, ${manifest.fileCount} příloh)` });
  return { blob, manifest: outManifest, filename: backupFileName(!!password) };
}

/** Export pouze fotografií a dokumentů s čitelnými názvy, tříděných do složek. */
export async function exportMedia(onProgress?: Progress): Promise<Blob> {
  const zip = new JSZip();
  const docs = await db.documents.toArray();
  const items = new Map((await db.items.toArray()).map((i) => [i.id, i.name]));
  const used = new Set<string>();
  const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 80) || 'soubor';
  let i = 0;
  for (const d of docs) {
    const f = await db.files.get(d.fileId);
    if (!f) continue;
    const ext = (f.name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
    const folder = clean(DOC_CATEGORY_LABELS[d.category] ?? 'Ostatní');
    const prefix = d.itemId && items.get(d.itemId) ? `${clean(items.get(d.itemId)!)} – ` : '';
    let name = `${folder}/${prefix}${clean(d.name)}${ext}`;
    let n = 2;
    while (used.has(name)) name = `${folder}/${prefix}${clean(d.name)} (${n++})${ext}`;
    used.add(name);
    zip.file(name, f.blob);
    if (++i % 10 === 0) onProgress?.(`Soubory ${i}/${docs.length}…`, i / docs.length);
  }
  const rooms = await db.rooms.toArray();
  for (const r of rooms) {
    if (!r.photoId) continue;
    const f = await db.files.get(r.photoId);
    if (f) zip.file(`Místnosti/${clean(r.name)}${(f.name.match(/\.[^.]+$/)?.[0] ?? '.jpg')}`, f.blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

// ─── Obnova ──────────────────────────────────────────────────

export class BackupError extends Error {}

export interface ParsedBackup {
  manifest: BackupManifest;
  data: Record<string, unknown[]>;
  files: StoredFile[];
  integrity: { checked: number; failed: string[]; missing: string[] };
}

export async function readManifest(file: Blob): Promise<BackupManifest> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new BackupError('Soubor není platný ZIP archiv.'); }
  const m = zip.file('manifest.json');
  if (!m) throw new BackupError('V archivu chybí manifest.json – nejde o zálohu aplikace DOMÁCNOST.');
  let manifest: BackupManifest;
  try { manifest = JSON.parse(await m.async('string')); } catch { throw new BackupError('Manifest zálohy je poškozený.'); }
  if (manifest.format !== BACKUP_FORMAT) throw new BackupError('Tento soubor není záloha aplikace DOMÁCNOST.');
  return manifest;
}

/** Načte, (de)šifruje a ověří zálohu. Nic nezapisuje do databáze. */
export async function parseBackup(file: Blob, password?: string, onProgress?: Progress): Promise<ParsedBackup> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new BackupError('Soubor není platný ZIP archiv.'); }
  const manifest = await readManifest(file);
  if (manifest.formatVersion > BACKUP_FORMAT_VERSION) throw new BackupError('Záloha byla vytvořena novější verzí aplikace. Nejprve aktualizujte aplikaci.');
  if (manifest.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError(`Záloha používá schéma databáze v${manifest.schemaVersion}, aplikace podporuje nejvýše v${SCHEMA_VERSION}. Aktualizujte aplikaci.`);
  }

  if (manifest.encrypted) {
    if (!password) throw new BackupError('Záloha je šifrovaná – zadejte heslo.');
    const payload = zip.file('payload.bin');
    if (!payload || !manifest.encryption) throw new BackupError('Šifrovaná záloha je neúplná.');
    onProgress?.('Dešifrování…');
    const plain = await decryptBytes(await payload.async('arraybuffer'), password, manifest.encryption);
    zip = await JSZip.loadAsync(plain);
    const inner = zip.file('manifest.json');
    if (!inner) throw new BackupError('Dešifrovaná záloha neobsahuje manifest.');
    const innerManifest: BackupManifest = JSON.parse(await inner.async('string'));
    manifest.checksums = innerManifest.checksums;
  }

  const checksums = manifest.checksums ?? {};
  const failed: string[] = [];
  const missing: string[] = [];
  let checked = 0;
  const data: Record<string, unknown[]> = {};

  for (const t of TABLES) {
    const path = `data/${t}.json`;
    const entry = zip.file(path);
    if (!entry) { if (checksums[path]) missing.push(path); data[t] = []; continue; }
    const buf = await entry.async('arraybuffer');
    if (checksums[path]) { checked++; if ((await sha256Hex(buf)) !== checksums[path]) failed.push(path); }
    try { data[t] = JSON.parse(new TextDecoder().decode(buf)); } catch { throw new BackupError(`Soubor ${path} je poškozený.`); }
    if (!Array.isArray(data[t])) throw new BackupError(`Soubor ${path} má neplatný formát.`);
  }

  const files: StoredFile[] = [];
  const metas = data.files as Omit<StoredFile, 'blob'>[];
  let i = 0;
  for (const meta of metas) {
    const path = `files/${meta.id}`;
    const entry = zip.file(path);
    if (!entry) { missing.push(path); continue; }
    const buf = await entry.async('arraybuffer');
    if (checksums[path]) { checked++; if ((await sha256Hex(buf)) !== checksums[path]) failed.push(path); }
    files.push({ ...meta, blob: new Blob([buf], { type: meta.mime }) });
    if (++i % 10 === 0) onProgress?.(`Kontrola příloh ${i}/${metas.length}…`, i / metas.length);
  }
  delete data.files;

  return { manifest, data, files, integrity: { checked, failed, missing } };
}

/** Přepíše celou databázi obsahem zálohy v jediné transakci (při chybě se nic nezmění). */
export async function restoreBackup(parsed: ParsedBackup): Promise<void> {
  const tables = TABLES.map((t) => db.table(t));
  await db.transaction('rw', tables, async () => {
    for (const t of TABLES) await db.table(t).clear();
    for (const t of TABLES) {
      if (t === 'files') continue;
      const rows = parsed.data[t] ?? [];
      if (rows.length) await db.table(t as TableName).bulkAdd(rows);
    }
    if (parsed.files.length) await db.files.bulkAdd(parsed.files);
    await db.activity.add({ id: uid(), at: nowIso(), entity: 'backup', text: `Obnovena záloha ze dne ${new Date(parsed.manifest.createdAt).toLocaleString('cs-CZ')}` });
    await db.settings.put({ key: 'baseSeeded', value: nowIso() });
  });
}

/** Uložení souboru: systémový dialog (pokud jej prohlížeč podporuje), jinak sdílení / stažení. */
export async function saveFile(blob: Blob, filename: string): Promise<'saved' | 'shared' | 'downloaded' | 'cancelled'> {
  const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<{ createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> }> };
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }] });
      const wr = await handle.createWritable();
      await wr.write(blob); await wr.close();
      return 'saved';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

/** Sdílení přes systémový panel (na iPhonu/iPadu → „Uložit do Souborů“ → iCloud Drive). */
export async function shareFile(blob: Blob, filename: string): Promise<boolean> {
  const file = new File([blob], filename, { type: 'application/zip' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; } catch { return false; }
  }
  return false;
}
