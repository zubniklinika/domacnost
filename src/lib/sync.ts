// Synchronizace DOMÁCNOSTI (iPad ↔ iPhone) přes šifrovanou synchronizační službu aplikace RODINA.
//
// Používá stejný server (Supabase) i stejný kód rodiny jako RODINA, ale data DOMÁCNOSTI jsou na serveru
// pod vlastními názvy tabulek („domacnost.…“), takže se s daty RODINY nikdy nepotkají. Vše se šifruje
// v zařízení (AES-GCM) – server vidí jen nečitelný obsah.
//
// Princip: u každého záznamu si pamatujeme otisk verze, kterou zná server. Při synchronizaci
//  1) odešleme nové, změněné a smazané záznamy (server odmítne starší verzi, než sám má – tu pak převezmeme),
//  2) stáhneme změny ostatních zařízení od posledního pořadového čísla (seq) a uložíme je,
//     kromě záznamů, které jsme mezitím sami změnili (ty odejdou při příští synchronizaci).
// Obsah souborů se nahrává zvlášť, ještě před jejich záznamem.
// Přihlášení a stav synchronizace jsou v samostatné databázi – nikdy se nedostanou do zálohy.
import Dexie, { type Table } from 'dexie';
import { db as mainDb, TABLES, type DomacnostDB, type TableName } from '../db/db';
import type { StoredFile } from '../db/types';
import { decryptBytes, decryptJson, deriveSyncKeys, encryptBytes, encryptJson, familyCodeCredentials, normalizeEmail, normalizeFamilyCode } from './syncCrypto';

/** Synchronizační služba aplikace RODINA (veřejná adresa a veřejný klíč – data chrání přihlášení a šifrování). */
export const SYNC_URL = 'https://xwgooosamqwqtmfqszdp.supabase.co';
export const SYNC_KEY = 'sb_publishable_bAsyb-QM-WTIKMTnupeYuw_96P23wrQ';
/** Předpona tabulek DOMÁCNOSTI na serveru – RODINA tyto záznamy přeskakuje. */
export const NS = 'domacnost.';
const BLOB_NS = 'domacnost-';
const PAGE = 500;
const BATCH = 100;
/** Nastavení, která patří jen tomuto zařízení. */
const LOCAL_SETTINGS = new Set(['lastBackupAt', 'storagePersisted', 'deviceName']);
export const isLocalSetting = (key: string) => LOCAL_SETTINGS.has(key) || key.startsWith('sync');

interface SyncState { k: string; t: string; h: string; ts?: string }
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

export interface Session { accessToken: string; refreshToken: string; expiresAt: number; userId: string }
export interface Account { email: string; userId: string; authSecret: string; session: Session }
interface RemoteRow { tbl: string; id: string; ts: string; deleted: boolean; payload: string | null; seq: number }
interface PushItem { tbl: string; id: string; ts: string; deleted: boolean; payload: string | null }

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
const updatedAt = (row: Record<string, unknown>) => (typeof row.updatedAt === 'string' ? row.updatedAt : undefined);

export class SyncError extends Error {
  constructor(message: string, public code: 'network' | 'auth' | 'notfound' | 'server' | 'key' = 'server') { super(message); }
}

export type Progress = (text: string) => void;
export interface SyncResult { pushed: number; pulled: number; filesUp: number; filesDown: number; skipped: number }

/** Synchronizační jádro – databáze a fetch se dají podstrčit (testy). */
export class SyncEngine {
  private running: Promise<SyncResult> | null = null;
  private key: CryptoKey | null = null;
  constructor(public db: DomacnostDB = mainDb, public sdb: SyncDB = new SyncDB(), private fetchFn: typeof fetch = (...a) => fetch(...a), private kdfIterations?: number) {}

  async getMeta<T>(key: string): Promise<T | undefined> { return (await this.sdb.meta.get(key))?.value as T | undefined; }
  async setMeta(key: string, value: unknown) { await this.sdb.meta.put({ key, value }); }
  async paired() { return !!(await this.getMeta<Account>('account')); }

  // ── Server ───────────────────────────────────────────────
  private async call(path: string, init: RequestInit & { token?: string } = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('apikey', SYNC_KEY);
    if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
    let r: Response;
    try {
      r = await this.fetchFn(SYNC_URL + path, { ...init, headers, cache: 'no-store' });
    } catch {
      throw new SyncError('Bez připojení k internetu – synchronizace proběhne později', 'network');
    }
    if (r.ok) return r;
    let msg = '';
    try { const j = await r.json(); msg = j.msg || j.message || j.error_description || j.error || ''; } catch { /* prázdné */ }
    if (r.status === 401 || r.status === 403 || (r.status === 400 && /invalid login|invalid_grant|credentials|refresh token/i.test(msg))) throw new SyncError(msg || 'Přihlášení selhalo', 'auth');
    if (r.status === 404 || (r.status === 400 && /not.?found/i.test(msg))) throw new SyncError(msg || 'Nenalezeno', 'notfound');
    throw new SyncError(msg || `Chyba serveru (${r.status})`, 'server');
  }

  private static post(body: unknown): RequestInit {
    return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  }

  private async signIn(email: string, authSecret: string): Promise<Session> {
    const r = await this.call('/auth/v1/token?grant_type=password', SyncEngine.post({ email, password: authSecret }));
    const j = await r.json() as { access_token: string; refresh_token: string; expires_in: number; user: { id: string } };
    return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: Date.now() + j.expires_in * 1000, userId: j.user.id };
  }

  /** Platná relace; vypršelou obnoví (nebo se přihlásí znovu odvozeným tajemstvím). */
  private async session(): Promise<Session> {
    const a = await this.getMeta<Account>('account');
    if (!a) throw new SyncError('Zařízení není propojené.', 'auth');
    if (a.session.expiresAt - Date.now() > 120_000) return a.session;
    let s: Session;
    try {
      const r = await this.call('/auth/v1/token?grant_type=refresh_token', SyncEngine.post({ refresh_token: a.session.refreshToken }));
      const j = await r.json() as { access_token: string; refresh_token: string; expires_in: number; user: { id: string } };
      s = { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: Date.now() + j.expires_in * 1000, userId: j.user.id };
    } catch (e) {
      if ((e as SyncError).code !== 'auth') throw e;
      s = await this.signIn(a.email, a.authSecret);
    }
    await this.setMeta('account', { ...a, session: s });
    return s;
  }

  private async cryptoKey(): Promise<CryptoKey> {
    if (this.key) return this.key;
    const k = await this.getMeta<CryptoKey>('key');
    if (!k) throw new SyncError('Zařízení není propojené.', 'auth');
    return (this.key = k);
  }

  private async pullRows(after: number): Promise<RemoteRow[]> {
    const s = await this.session();
    const q = `select=tbl,id,ts,deleted,payload,seq&tbl=like.${encodeURIComponent(NS + '*')}&seq=gt.${after}&order=seq.asc&limit=${PAGE}`;
    return (await this.call(`/rest/v1/records?${q}`, { token: s.accessToken })).json();
  }

  private async fetchRows(tbl: string, ids: string[]): Promise<RemoteRow[]> {
    const s = await this.session();
    const list = ids.map((i) => `"${i.replace(/"/g, '\\"')}"`).join(',');
    return (await this.call(`/rest/v1/records?select=tbl,id,ts,deleted,payload,seq&tbl=eq.${encodeURIComponent(tbl)}&id=in.(${encodeURIComponent(list)})`, { token: s.accessToken })).json();
  }

  /** Jsou už na serveru nějaká data DOMÁCNOSTI? */
  async remoteHasData(): Promise<boolean> {
    const s = await this.session();
    const rows = await (await this.call(`/rest/v1/records?select=id&tbl=like.${encodeURIComponent(NS + '*')}&deleted=is.false&limit=1`, { token: s.accessToken })).json() as unknown[];
    return rows.length > 0;
  }

  private blobPath(userId: string, id: string) { return `/storage/v1/object/files/${userId}/${encodeURIComponent(BLOB_NS + id)}`; }

  // ── Propojení ────────────────────────────────────────────
  private async connectWith(email: string, authSecret: string, key: CryptoKey) {
    const session = await this.signIn(email, authSecret);
    await this.sdb.transaction('rw', this.sdb.state, this.sdb.meta, this.sdb.pending, async () => {
      await this.sdb.state.clear(); await this.sdb.meta.clear(); await this.sdb.pending.clear();
      await this.setMeta('account', { email, userId: session.userId, authSecret, session } satisfies Account);
      await this.setMeta('key', key);
      await this.setMeta('lastSeq', 0); await this.setMeta('mode', 'new');
    });
    this.key = key;
  }

  /** Propojení kódem rodiny – stejným, jaký používá aplikace RODINA. */
  async connectWithCode(input: string) {
    const code = normalizeFamilyCode(input);
    if (!code) throw new SyncError('Kód nemá správný tvar – zkopírujte ho celý (20 znaků)', 'auth');
    const { email, password } = await familyCodeCredentials(code);
    const { authSecret, key } = await deriveSyncKeys(email, password, this.kdfIterations);
    try { await this.connectWith(email, authSecret, key); } catch (e) {
      if ((e as SyncError).code === 'auth') throw new SyncError('Neplatný kód rodiny', 'auth');
      throw e;
    }
  }

  /** Propojení e-mailem a heslem rodinného účtu RODINY. */
  async connectWithPassword(email: string, password: string) {
    const e = normalizeEmail(email);
    const { authSecret, key } = await deriveSyncKeys(e, password, this.kdfIterations);
    try { await this.connectWith(e, authSecret, key); } catch (err) {
      if ((err as SyncError).code === 'auth') throw new SyncError('Nesprávný e-mail nebo heslo', 'auth');
      throw err;
    }
  }

  /** Převezme propojení z aplikace RODINA ve stejném prohlížeči (stejná adresa zubniklinika.github.io). */
  async connectFromRodina(found: { email: string; authSecret: string; key: CryptoKey }) {
    await this.connectWith(found.email, found.authSecret, found.key);
  }

  /** Odpojí zařízení (data v zařízení i na serveru zůstanou). */
  async unpair() {
    const a = await this.getMeta<Account>('account');
    if (a) await this.call('/auth/v1/logout', { method: 'POST', token: a.session.accessToken }).catch(() => undefined);
    await this.sdb.transaction('rw', this.sdb.state, this.sdb.meta, this.sdb.pending, async () => {
      await this.sdb.state.clear(); await this.sdb.meta.clear(); await this.sdb.pending.clear();
    });
    this.key = null;
  }

  /** První synchronizace druhého zařízení: data v tomto zařízení nahradí data ze serveru. */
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
    if (!(await this.paired())) throw new SyncError('Zařízení není propojené.', 'auth');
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
      const err = e as SyncError;
      const msg = err.name === 'OperationError' ? 'Data na serveru nejdou rozšifrovat – byl použit jiný kód rodiny?' : err.message;
      await this.setMeta('lastError', msg);
      if (err.code === 'auth') await this.setMeta('revoked', true);
      throw err.name === 'OperationError' ? new SyncError(msg, 'key') : e;
    }
  }

  // ── Odeslání ─────────────────────────────────────────────
  private async push(res: SyncResult, onProgress?: Progress) {
    const now = new Date().toISOString();
    const key = await this.cryptoKey();
    const out: { item: PushItem; k: string; t: TableName; h: string | null; ts: string }[] = [];
    for (const t of TABLES) {
      const rows = (await this.db.table(t).toArray()) as Record<string, unknown>[];
      const st = new Map((await this.sdb.state.where('t').equals(t).toArray()).map((s) => [s.k, s]));
      const seen = new Set<string>();
      for (const row of rows) {
        if (!synced(t, row)) continue;
        const id = pk(t, row);
        const k = keyOf(t, id);
        seen.add(k);
        const h = rowHash(t, row);
        const prev = st.get(k);
        if (prev?.h === h) continue;
        if (t === 'files') {
          // obsah souboru musí být na serveru dřív než jeho záznam
          try { await this.uploadFile(row as unknown as StoredFile, key, onProgress); res.filesUp++; } catch (e) {
            if ((e as SyncError).code === 'auth' || (e as SyncError).code === 'network') throw e;
            res.skipped++; continue;
          }
        }
        const u = updatedAt(row);
        const ts = u && u > (prev?.ts ?? '') && u <= now ? u : now;
        out.push({ item: { tbl: NS + t, id, ts, deleted: false, payload: await encryptJson(key, payload(t, row)) }, k, t, h, ts });
      }
      for (const [k, s] of st) {
        if (seen.has(k)) continue;
        const ts = now > (s.ts ?? '') ? now : s.ts!;
        out.push({ item: { tbl: NS + t, id: k.slice(t.length + 1), ts, deleted: true, payload: null }, k, t, h: null, ts });
      }
    }
    for (let i = 0; i < out.length; i += BATCH) {
      const batch = out.slice(i, i + BATCH);
      onProgress?.(`Odesílám změny ${Math.min(i + BATCH, out.length)} / ${out.length}`);
      const s = await this.session();
      const rejected = await (await this.call('/rest/v1/rpc/push_records', { ...SyncEngine.post({ items: batch.map((b) => b.item) }), token: s.accessToken })).json() as { tbl: string; id: string }[];
      const rej = new Set(rejected.map((r) => keyOf(r.tbl.slice(NS.length), r.id)));
      await this.sdb.transaction('rw', this.sdb.state, async () => {
        for (const b of batch) {
          if (rej.has(b.k)) continue;
          if (b.h === null) await this.sdb.state.delete(b.k);
          else await this.sdb.state.put({ k: b.k, t: b.t, h: b.h, ts: b.ts });
        }
      });
      for (const b of batch) {
        if (b.h === null && b.t === 'files' && !rej.has(b.k)) await this.call(this.blobPath(s.userId, b.k.slice(6)), { method: 'DELETE', token: s.accessToken }).catch(() => undefined);
      }
      res.pushed += batch.length - rej.size;
      // server má novější verzi – převzít ji
      const byTable = new Map<string, string[]>();
      for (const r of rejected) byTable.set(r.tbl, [...(byTable.get(r.tbl) ?? []), r.id]);
      for (const [tbl, ids] of byTable) {
        for (const id of ids) await this.sdb.state.delete(keyOf(tbl.slice(NS.length), id));
        for (const row of await this.fetchRows(tbl, ids)) if (await this.apply(row, key, res, true)) res.pulled++;
      }
    }
  }

  private async uploadFile(f: StoredFile, key: CryptoKey, onProgress?: Progress) {
    onProgress?.(`Nahrávám ${f.name}`);
    const s = await this.session();
    const data = await encryptBytes(key, new Uint8Array(await f.blob.arrayBuffer()));
    await this.call(this.blobPath(s.userId, f.id), {
      method: 'POST', token: s.accessToken, body: data as BodyInit,
      headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' },
    });
  }

  private async downloadFile(id: string, mime: string, key: CryptoKey): Promise<Blob> {
    const s = await this.session();
    const r = await this.call(`/storage/v1/object/authenticated/files/${s.userId}/${encodeURIComponent(BLOB_NS + id)}`, { token: s.accessToken });
    const bytes = await decryptBytes(key, new Uint8Array(await r.arrayBuffer()));
    return new Blob([bytes as BlobPart], { type: mime || 'application/octet-stream' });
  }

  // ── Stažení ──────────────────────────────────────────────
  private async pull(res: SyncResult, onProgress?: Progress) {
    const key = await this.cryptoKey();
    let since = (await this.getMeta<number>('lastSeq')) ?? 0;
    for (;;) {
      const rows = await this.pullRows(since);
      if (!rows.length) break;
      onProgress?.(`Stahuji změny (${res.pulled + rows.length})`);
      for (const r of rows) if (await this.apply(r, key, res)) res.pulled++;
      since = rows[rows.length - 1].seq;
      await this.setMeta('lastSeq', since);
      if (rows.length < PAGE) break;
    }
  }

  /** Uloží jeden záznam ze serveru. Vrací false, pokud ho přeskočil kvůli neodeslané místní změně. */
  private async apply(r: RemoteRow, key: CryptoKey, res: SyncResult, force = false): Promise<boolean> {
    if (!r.tbl.startsWith(NS)) return false;
    const t = r.tbl.slice(NS.length) as TableName;
    if (!(TABLES as readonly string[]).includes(t)) return false;
    if (t === 'settings' && isLocalSetting(r.id)) return false;
    const d = r.deleted || !r.payload ? null : await decryptJson<Record<string, unknown>>(key, r.payload);
    const table = this.db.table(t);
    const k = keyOf(t, r.id);
    const local = (await table.get(r.id)) as Record<string, unknown> | undefined;
    const st = await this.sdb.state.get(k);
    // místní změna, kterou server ještě nezná → ponechat, odejde příště (server rozhodne, která je novější)
    if (!force && local && (!st || rowHash(t, local) !== st.h)) {
      if (d && rowHash(t, d) === rowHash(t, local)) { await this.sdb.state.put({ k, t, h: rowHash(t, local), ts: r.ts }); return true; }
      return false;
    }
    if (!d) {
      if (local) await table.delete(r.id);
      await this.sdb.state.delete(k);
      await this.sdb.pending.delete(r.id);
      return true;
    }
    if (t === 'files') {
      const meta = d as unknown as Omit<StoredFile, 'blob'>;
      const same = local && (local as unknown as StoredFile).size === meta.size && (local as unknown as StoredFile).sha256 === meta.sha256;
      let blob = same ? (local as unknown as StoredFile).blob : null;
      if (!blob) {
        try { blob = await this.downloadFile(r.id, meta.mime, key); res.filesDown++; } catch (e) {
          if ((e as SyncError).code === 'notfound') { await this.sdb.pending.put({ id: r.id, d, ts: r.ts }); return false; }
          throw e;
        }
      }
      await table.put({ ...d, blob });
    } else {
      await table.put(d);
    }
    await this.sdb.state.put({ k, t, h: rowHash(t, d), ts: r.ts });
    return true;
  }

  private async retryPending(res: SyncResult, onProgress?: Progress) {
    const pend = await this.sdb.pending.toArray();
    if (!pend.length) return;
    const key = await this.cryptoKey();
    for (const p of pend) {
      onProgress?.('Stahuji soubory…');
      const payload = await encryptJson(key, p.d);
      if (await this.apply({ tbl: NS + 'files', id: p.id, ts: p.ts, deleted: false, payload, seq: 0 }, key, res)) await this.sdb.pending.delete(p.id);
    }
  }
}

/**
 * Propojení aplikace RODINA ve stejném prohlížeči (obě aplikace jsou na adrese zubniklinika.github.io).
 * Jen čte – databázi RODINY nikdy nevytváří ani nemění.
 */
export async function findRodinaConnection(): Promise<{ email: string; authSecret: string; key: CryptoKey } | null> {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB.databases) return null;
    if (!(await indexedDB.databases()).some((d) => d.name === 'rodina')) return null;
    const idb = await new Promise<IDBDatabase>((ok, ko) => { const q = indexedDB.open('rodina'); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); q.onupgradeneeded = () => { q.transaction?.abort(); }; });
    try {
      if (!idb.objectStoreNames.contains('syncMeta')) return null;
      const get = (k: string) => new Promise<unknown>((ok, ko) => { const q = idb.transaction('syncMeta').objectStore('syncMeta').get(k); q.onsuccess = () => ok((q.result as { value?: unknown } | undefined)?.value); q.onerror = () => ko(q.error); });
      const account = await get('account') as { email?: string; authSecret?: string } | undefined;
      const key = await get('key') as CryptoKey | undefined;
      return account?.email && account.authSecret && key ? { email: account.email, authSecret: account.authSecret, key } : null;
    } finally { idb.close(); }
  } catch { return null; }
}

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
