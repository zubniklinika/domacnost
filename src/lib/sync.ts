// Synchronizace DOMÁCNOSTI přes server RODINY (iPad ↔ iPhone).
//
// Princip: u každého záznamu si pamatujeme otisk (hash) verze, kterou zná server. Při synchronizaci
//  1) najdeme záznamy, jejichž otisk se liší (nové / změněné) nebo které zmizely (smazané), a odešleme je,
//  2) stáhneme změny ostatních zařízení od posledního pořadového čísla (seq) a uložíme je,
//     kromě záznamů, které jsme mezitím sami změnili (ty odejdou při příští synchronizaci).
// Při souběžné změně téhož záznamu vyhrává novější změna. Soubory se nahrávají po částech (max 3 MB).
// Klíč zařízení a stav synchronizace jsou v samostatné databázi – nikdy se nedostanou do zálohy.
import Dexie, { type Table } from 'dexie';
import { db as mainDb, TABLES, type DomacnostDB, type TableName } from '../db/db';
import type { StoredFile } from '../db/types';

export const DEFAULT_SERVER = 'https://rodina-murex.vercel.app';
const PART = 3 * 1024 * 1024;
const BATCH_BYTES = 900 * 1024;
const BATCH_COUNT = 400;
/** Nastavení, která patří jen tomuto zařízení. */
const LOCAL_SETTINGS = new Set(['lastBackupAt', 'storagePersisted', 'deviceName']);
export const isLocalSetting = (key: string) => LOCAL_SETTINGS.has(key) || key.startsWith('sync');

interface SyncState { k: string; t: string; h: string }
interface SyncMeta { key: string; value: unknown }
interface PendingFile { id: string; d: Record<string, unknown>; ts: string }

export class SyncDB extends Dexie {
  state!: Table<SyncState, string>;
  meta!: Table<SyncMeta, string>;
  pending!: Table<PendingFile, string>;
  constructor(name = 'domacnost-sync') {
    super(name);
    this.version(1).stores({ state: 'k, t', meta: 'key', pending: 'id' });
  }
}

export interface Change { t: string; id: string; del: boolean; ts: string; d?: Record<string, unknown> | null; seq?: number }
export interface Status { records: number; lastSeq: number; device: string; user: string; files: number; filesSize: number }

/** Rychlý 53bitový otisk řetězce (cyrb53). */
export function hash(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const keyOf = (t: string, id: string) => `${t}:${id}`;
const pk = (t: TableName, row: Record<string, unknown>) => String(t === 'settings' ? row.key : row.id);
/** Data záznamu k odeslání (u souborů bez obsahu – ten se nahrává zvlášť). */
function payload(t: TableName, row: Record<string, unknown>): Record<string, unknown> {
  if (t !== 'files') return row;
  const { blob: _b, ...meta } = row as unknown as StoredFile; void _b;
  return meta as unknown as Record<string, unknown>;
}
const rowHash = (t: TableName, row: Record<string, unknown>) => hash(JSON.stringify(payload(t, row)));
const synced = (t: TableName, row: Record<string, unknown>) => !(t === 'settings' && isLocalSetting(String(row.key)));

export class SyncError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

export type Progress = (text: string, part?: number) => void;

/** Synchronizační jádro – databáze a fetch se dají podstrčit (testy). */
export class SyncEngine {
  private running: Promise<SyncResult> | null = null;
  constructor(public db: DomacnostDB = mainDb, public sdb: SyncDB = new SyncDB(), private fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  async getMeta<T>(key: string): Promise<T | undefined> { return (await this.sdb.meta.get(key))?.value as T | undefined; }
  async setMeta(key: string, value: unknown) { await this.sdb.meta.put({ key, value }); }
  async paired() { return !!(await this.getMeta<string>('token')); }

  private async api(path: string, init: RequestInit = {}, auth = true): Promise<Response> {
    const server = (await this.getMeta<string>('server')) ?? DEFAULT_SERVER;
    const token = await this.getMeta<string>('token');
    let r: Response;
    try {
      r = await this.fetchFn(`${server.replace(/\/$/, '')}/api/domacnost-sync/${path}`, {
        ...init, headers: { ...(init.headers ?? {}), ...(auth && token ? { Authorization: `Bearer ${token}` } : {}) },
      });
    } catch {
      throw new SyncError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'Zařízení je offline.' : 'RODINA není dostupná.', 0);
    }
    if (!r.ok) {
      const msg = ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Chyba serveru (${r.status})`;
      throw new SyncError(msg, r.status);
    }
    return r;
  }

  /** Výměna jednorázového kódu z RODINY za klíč zařízení. */
  async pair(server: string, code: string, deviceName: string) {
    await this.setMeta('server', server.trim().replace(/\/$/, '') || DEFAULT_SERVER);
    const r = await this.api('pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, deviceName }) }, false);
    await this.connected((await r.json()) as { token: string; user: string }, deviceName);
  }

  private async connected(j: { token: string; user: string }, deviceName: string) {
    await this.sdb.transaction('rw', this.sdb.state, this.sdb.meta, this.sdb.pending, async () => {
      await this.sdb.state.clear(); await this.sdb.pending.clear();
      await this.setMeta('token', j.token); await this.setMeta('user', j.user); await this.setMeta('device', deviceName);
      await this.setMeta('lastSeq', 0); await this.setMeta('mode', 'new'); await this.setMeta('revoked', null);
    });
  }

  /**
   * Přihlášení účtem RODINY. Heslo se neukládá – RODINA vrátí vlastní klíč zařízení.
   * Má-li účet dvoufázové ověření, vrátí { need2fa: true } a volá se znovu s kódem.
   */
  async login(server: string, email: string, password: string, code: string | undefined, deviceName: string): Promise<{ ok: true } | { need2fa: true }> {
    await this.setMeta('server', server.trim().replace(/\/$/, '') || DEFAULT_SERVER);
    const r = await this.api('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password, code: code?.trim() || undefined, deviceName }) }, false);
    const j = (await r.json()) as { token?: string; user?: string; need2fa?: boolean };
    if (!j.token) return { need2fa: true };
    await this.connected({ token: j.token, user: j.user ?? '' }, deviceName);
    return { ok: true };
  }

  /** Kód pro další zařízení (např. iPhone) – vytvoří ho už připojené zařízení. */
  async invite(): Promise<{ code: string; until: string }> { return (await this.api('invite', { method: 'POST' })).json(); }

  async status(): Promise<Status> { return (await this.api('status')).json(); }

  /** Odpojí zařízení (data v zařízení zůstanou). */
  async unpair() {
    // klíč zneplatnit i v RODINĚ (když to nejde, např. offline, zůstane zařízení v RODINĚ v seznamu k ručnímu odpojení)
    if ((await this.paired()) && !(await this.getMeta<boolean>('revoked'))) await this.api('logout', { method: 'POST' }).catch(() => {});
    await this.sdb.transaction('rw', this.sdb.state, this.sdb.meta, this.sdb.pending, async () => {
      const server = await this.getMeta<string>('server');
      await this.sdb.state.clear(); await this.sdb.meta.clear(); await this.sdb.pending.clear();
      if (server) await this.setMeta('server', server);
    });
  }

  /** První synchronizace druhého zařízení: data v tomto zařízení nahradí data z RODINY. */
  async replaceLocal(onProgress?: Progress) {
    const keep = (await this.db.settings.toArray()).filter((s) => isLocalSetting(s.key));
    await this.db.transaction('rw', TABLES.map((t) => this.db.table(t)), async () => {
      for (const t of TABLES) await this.db.table(t).clear();
      if (keep.length) await this.db.settings.bulkPut(keep);
    });
    await this.sdb.state.clear(); await this.sdb.pending.clear();
    await this.setMeta('lastSeq', 0); await this.setMeta('mode', 'ready');
    return this.sync(onProgress);
  }

  /** Spustí synchronizaci (souběžná volání sdílí jeden běh). */
  sync(onProgress?: Progress): Promise<SyncResult> {
    if (!this.running) this.running = this.run(onProgress).finally(() => { this.running = null; });
    return this.running;
  }

  private async run(onProgress?: Progress): Promise<SyncResult> {
    if (!(await this.paired())) throw new SyncError('Zařízení není připojené.');
    const res: SyncResult = { pushed: 0, pulled: 0, filesUp: 0, filesDown: 0, skipped: 0 };
    try {
      await this.push(res, onProgress);
      await this.pull(res, onProgress);
      await this.retryPending(res, onProgress);
      await this.setMeta('lastSyncAt', new Date().toISOString());
      await this.setMeta('lastError', null);
      await this.setMeta('mode', 'ready');
      return res;
    } catch (e) {
      await this.setMeta('lastError', (e as Error).message);
      if (e instanceof SyncError && e.status === 401) await this.setMeta('revoked', true);
      throw e;
    }
  }

  // ── Odeslání ─────────────────────────────────────────────
  private async push(res: SyncResult, onProgress?: Progress) {
    const ts = new Date().toISOString();
    const out: { c: Change; k: string; h: string | null }[] = [];
    for (const t of TABLES) {
      const rows = (await this.db.table(t).toArray()) as Record<string, unknown>[];
      const st = new Map((await this.sdb.state.where('t').equals(t).toArray()).map((s) => [s.k, s.h]));
      const seen = new Set<string>();
      for (const row of rows) {
        if (!synced(t, row)) continue;
        const id = pk(t, row);
        const k = keyOf(t, id);
        seen.add(k);
        const h = rowHash(t, row);
        if (st.get(k) === h) continue;
        if (t === 'files') {
          // obsah souboru musí být na serveru dřív než jeho záznam
          try { await this.uploadFile(row as unknown as StoredFile, onProgress); res.filesUp++; } catch (e) {
            if (e instanceof SyncError && (e.status === 401 || e.status === 0)) throw e;
            res.skipped++; continue;
          }
        }
        out.push({ c: { t, id, del: false, ts, d: payload(t, row) }, k, h });
      }
      for (const k of st.keys()) if (!seen.has(k)) out.push({ c: { t, id: k.slice(t.length + 1), del: true, ts }, k, h: null });
    }
    // po dávkách (limit velikosti požadavku)
    for (let i = 0; i < out.length;) {
      const batch: typeof out = [];
      let size = 0;
      while (i < out.length && batch.length < BATCH_COUNT) {
        const s = JSON.stringify(out[i].c).length;
        if (batch.length && size + s > BATCH_BYTES) break;
        batch.push(out[i]); size += s; i++;
      }
      onProgress?.(`Odesílám změny ${Math.min(i, out.length)} / ${out.length}`, i / out.length);
      await this.api('push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes: batch.map((b) => b.c) }) });
      await this.sdb.transaction('rw', this.sdb.state, async () => {
        for (const b of batch) {
          if (b.h === null) await this.sdb.state.delete(b.k);
          else await this.sdb.state.put({ k: b.k, t: b.c.t, h: b.h });
        }
      });
      res.pushed += batch.length;
    }
  }

  private async uploadFile(f: StoredFile, onProgress?: Progress) {
    const size = f.blob.size;
    const parts = Math.max(1, Math.ceil(size / PART));
    for (let p = 0; p < parts; p++) {
      onProgress?.(`Nahrávám ${f.name}${parts > 1 ? ` (${p + 1}/${parts})` : ''}`);
      const chunk = f.blob.slice(p * PART, Math.min(size, (p + 1) * PART));
      await this.api(`files/${encodeURIComponent(f.id)}?part=${p}&parts=${parts}&size=${size}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: await chunk.arrayBuffer() });
    }
  }

  private async downloadFile(id: string, mime: string): Promise<Blob> {
    const info = (await (await this.api(`files/${encodeURIComponent(id)}`)).json()) as { parts: number };
    const chunks: ArrayBuffer[] = [];
    for (let p = 0; p < info.parts; p++) chunks.push(await (await this.api(`files/${encodeURIComponent(id)}?part=${p}`)).arrayBuffer());
    return new Blob(chunks, { type: mime || 'application/octet-stream' });
  }

  // ── Stažení ──────────────────────────────────────────────
  private async pull(res: SyncResult, onProgress?: Progress) {
    let since = (await this.getMeta<number>('lastSeq')) ?? 0;
    for (;;) {
      const page = (await (await this.api(`changes?since=${since}&limit=500`)).json()) as { changes: Change[]; last: number; more: boolean };
      if (page.changes.length) onProgress?.(`Stahuji změny (${res.pulled + page.changes.length})`);
      for (const c of page.changes) if (await this.apply(c, res)) res.pulled++;
      since = page.last;
      await this.setMeta('lastSeq', since);
      if (!page.more) break;
    }
  }

  /** Uloží jednu změnu ze serveru. Vrací false, pokud ji přeskočila kvůli neodeslané místní změně. */
  private async apply(c: Change, res: SyncResult): Promise<boolean> {
    if (!(TABLES as readonly string[]).includes(c.t)) return false;
    const t = c.t as TableName;
    if (t === 'settings' && isLocalSetting(c.id)) return false;
    const table = this.db.table(t);
    const k = keyOf(t, c.id);
    const local = (await table.get(c.id)) as Record<string, unknown> | undefined;
    const st = await this.sdb.state.get(k);
    // místní změna, kterou server ještě nezná → ponechat, odejde příště (vyhraje novější)
    if (local && (!st || rowHash(t, local) !== st.h)) {
      if (!c.del && c.d && rowHash(t, c.d) === rowHash(t, local)) { await this.sdb.state.put({ k, t, h: rowHash(t, local) }); return true; }
      return false;
    }
    if (c.del || !c.d) {
      if (local) await table.delete(c.id);
      await this.sdb.state.delete(k);
      await this.sdb.pending.delete(c.id);
      return true;
    }
    if (t === 'files') {
      const meta = c.d as unknown as Omit<StoredFile, 'blob'>;
      const same = local && (local as unknown as StoredFile).size === meta.size && (local as unknown as StoredFile).sha256 === meta.sha256;
      let blob = same ? (local as unknown as StoredFile).blob : null;
      if (!blob) {
        try { blob = await this.downloadFile(c.id, meta.mime); res.filesDown++; } catch (e) {
          if (e instanceof SyncError && e.status === 404) { await this.sdb.pending.put({ id: c.id, d: c.d, ts: c.ts }); return false; }
          throw e;
        }
      }
      await table.put({ ...c.d, blob });
    } else {
      await table.put(c.d);
    }
    await this.sdb.state.put({ k, t, h: rowHash(t, c.d) });
    return true;
  }

  private async retryPending(res: SyncResult, onProgress?: Progress) {
    for (const p of await this.sdb.pending.toArray()) {
      onProgress?.('Stahuji soubory…');
      if (await this.apply({ t: 'files', id: p.id, del: false, ts: p.ts, d: p.d }, res)) await this.sdb.pending.delete(p.id);
    }
  }
}

export interface SyncResult { pushed: number; pulled: number; filesUp: number; filesDown: number; skipped: number }

// ── Aplikace: automatická synchronizace ─────────────────────
export const engine = new SyncEngine();
type Listener = () => void;
const listeners = new Set<Listener>();
export const syncUi = { busy: false, text: '', error: '' as string | null };
const emit = () => listeners.forEach((l) => l());
export function onSyncChange(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }

export async function syncNow(): Promise<SyncResult | null> {
  if (!(await engine.paired()) || (await engine.getMeta<boolean>('revoked')) || (await engine.getMeta<string>('mode')) === 'new') return null;
  syncUi.busy = true; syncUi.text = 'Synchronizuji…'; emit();
  try {
    const r = await engine.sync((text) => { syncUi.text = text; emit(); });
    syncUi.error = null;
    return r;
  } catch (e) {
    syncUi.error = (e as Error).message;
    return null;
  } finally {
    syncUi.busy = false; syncUi.text = ''; emit();
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Synchronizace chvíli po poslední změně v databázi. */
export function scheduleSync(ms = 4000) {
  clearTimeout(timer);
  timer = setTimeout(() => { void syncNow(); }, ms);
}

let started = false;
/** Automatická synchronizace: při spuštění, po změnách, při návratu do aplikace a každou minutu. */
export function startAutoSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    // změny vlastní synchronizační databáze ignorovat
    if (syncUi.busy || !Object.keys(parts).some((k) => k.includes(`/${mainDb.name}/`) || k.startsWith(`idb://${mainDb.name}/`))) return;
    scheduleSync();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(500); });
  window.addEventListener('online', () => scheduleSync(500));
  setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 60_000);
  scheduleSync(1500);
}
