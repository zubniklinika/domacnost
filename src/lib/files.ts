import { db } from '../db/db';
import type { DocCategory, DocumentRecord, StoredFile } from '../db/types';
import { nowIso, today, uid } from './format';
import { logActivity } from './repo';

export async function sha256Hex(data: ArrayBuffer | Blob): Promise<string> {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MAX_IMAGE_EDGE = 2560;
const COMPRESS_THRESHOLD = 1.5 * 1024 * 1024;

/** Velké fotografie zmenší (max. 2560 px), aby šetřily místo v zařízení. Ostatní soubory beze změny. */
export async function maybeCompressImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < COMPRESS_THRESHOLD) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.86));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

export interface AttachLinks {
  itemId?: string | null;
  taskId?: string | null;
  taskLogId?: string | null;
  serviceId?: string | null;
  roomId?: string | null;
  areaId?: string | null;
}

export class StorageFullError extends Error {}

/** Uloží soubor (blob) a vytvoří k němu záznam v archivu dokumentů. */
export async function addDocumentFromFile(
  file: File,
  category: DocCategory,
  links: AttachLinks = {},
  meta: { name?: string; note?: string; date?: string } = {},
): Promise<DocumentRecord> {
  const isImage = file.type.startsWith('image/');
  const blob = isImage ? await maybeCompressImage(file) : file;
  const mime = blob.type || file.type || 'application/octet-stream';
  const ts = nowIso();
  const stored: StoredFile = {
    id: uid(), blob, name: file.name, mime, size: blob.size, sha256: await sha256Hex(blob), createdAt: ts,
  };
  const doc: DocumentRecord = {
    id: uid(), name: meta.name || file.name.replace(/\.[^.]+$/, ''), category, fileId: stored.id, mime,
    size: blob.size, date: meta.date ?? today(), note: meta.note, itemId: links.itemId ?? null,
    taskId: links.taskId ?? null, taskLogId: links.taskLogId ?? null, serviceId: links.serviceId ?? null,
    roomId: links.roomId ?? null, areaId: links.areaId ?? null, createdAt: ts, updatedAt: ts, archived: 0,
  };
  try {
    await db.transaction('rw', db.files, db.documents, db.activity, async () => {
      await db.files.add(stored);
      await db.documents.add(doc);
      await logActivity('document', `Nahrán dokument „${doc.name}“`, doc.id);
    });
  } catch (e) {
    if (e instanceof Error && /quota/i.test(e.name + e.message)) {
      throw new StorageFullError('V zařízení není dost místa pro uložení souboru.');
    }
    throw e;
  }
  return doc;
}

/** Uloží samostatný soubor (např. fotografii místnosti) bez záznamu v archivu dokumentů. */
export async function storeFile(file: File): Promise<string> {
  const blob = file.type.startsWith('image/') ? await maybeCompressImage(file) : file;
  const id = uid();
  await db.files.add({ id, blob, name: file.name, mime: blob.type || file.type, size: blob.size, sha256: await sha256Hex(blob), createdAt: nowIso() });
  return id;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function openStoredFile(fileId: string) {
  const f = await db.files.get(fileId);
  if (!f) throw new Error('Soubor nebyl nalezen.');
  const url = URL.createObjectURL(f.blob);
  const w = window.open(url, '_blank');
  if (!w) downloadBlob(f.blob, f.name);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
