// @vitest-environment node
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DomacnostDB } from '../db/db';
import type { Item, MaintenanceTask } from '../db/types';
import { NS, SYNC_URL, SyncDB, SyncEngine } from '../lib/sync';
import { deriveSyncKeys, familyCodeCredentials } from '../lib/syncCrypto';

const ts = '2026-01-01T00:00:00.000Z';
const item = (id: string, o: Partial<Item> = {}): Item => ({ id, name: id, createdAt: ts, updatedAt: ts, archived: 0, ...o } as Item);
const CODE = 'ABCD-2345-EFGH-6789-JKMN';
const ITER = 1000; // v testech rychlé odvození klíče

/**
 * Synchronizační služba RODINY (Supabase) v paměti: přihlášení, tabulka records chráněná po uživatelích (RLS),
 * RPC push_records (novější vyhrává, starší vrátí jako odmítnutou) a úložiště souborů.
 */
function fakeSupabase() {
  let seq = 0, n = 0;
  const users = new Map<string, { id: string; secret: string }>();
  const tokens = new Map<string, string>(); // access/refresh token → userId
  const recs = new Map<string, { uid: string; tbl: string; id: string; ts: string; deleted: boolean; payload: string | null; seq: number }>();
  const blobs = new Map<string, Uint8Array>();
  const res = (body: unknown, status = 200) => new Response(body instanceof Uint8Array ? new Blob([body as BlobPart]) : JSON.stringify(body), { status });
  const session = (uid: string) => {
    const a = `at${++n}`, r = `rt${n}`;
    tokens.set(a, uid); tokens.set(r, uid);
    return res({ access_token: a, refresh_token: r, expires_in: 3600, user: { id: uid } });
  };
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    expect(url.origin).toBe(SYNC_URL);
    const h = new Headers(init?.headers);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    if (url.pathname === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'password') {
        const u = users.get(body.email);
        return u && u.secret === body.password ? session(u.id) : res({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      }
      const uid = tokens.get(body.refresh_token);
      return uid ? session(uid) : res({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400);
    }
    const uid = tokens.get(h.get('Authorization')?.slice(7) ?? '');
    if (!uid) return res({ message: 'JWT expired' }, 401);
    if (url.pathname === '/auth/v1/logout') { tokens.delete(h.get('Authorization')!.slice(7)); return res({}); }
    if (url.pathname === '/rest/v1/records') {
      const p = url.searchParams;
      let rows = [...recs.values()].filter((r) => r.uid === uid);
      const tbl = p.get('tbl');
      if (tbl?.startsWith('like.')) { const pre = tbl.slice(5).replace(/\*$/, ''); rows = rows.filter((r) => r.tbl.startsWith(pre)); }
      if (tbl?.startsWith('eq.')) rows = rows.filter((r) => r.tbl === tbl.slice(3));
      const ids = p.get('id'); if (ids) { const list = ids.slice(4, -1).split(',').map((s) => JSON.parse(s)); rows = rows.filter((r) => list.includes(r.id)); }
      if (p.get('deleted') === 'is.false') rows = rows.filter((r) => !r.deleted);
      const gt = p.get('seq'); if (gt) rows = rows.filter((r) => r.seq > Number(gt.slice(3)));
      rows.sort((a, b) => a.seq - b.seq);
      const lim = p.get('limit'); if (lim) rows = rows.slice(0, Number(lim));
      return res(rows.map(({ uid: _u, ...r }) => r));
    }
    if (url.pathname === '/rest/v1/rpc/push_records') {
      const rejected: { tbl: string; id: string }[] = [];
      for (const it of body.items) {
        const k = `${uid}|${it.tbl}|${it.id}`;
        const cur = recs.get(k);
        if (cur && cur.ts > it.ts) { rejected.push({ tbl: it.tbl, id: it.id }); continue; }
        recs.set(k, { uid, ...it, seq: ++seq });
      }
      return res(rejected);
    }
    const m = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?files\/([^/]+)\/(.+)$/);
    if (m) {
      if (m[1] !== uid) return res({ message: 'Unauthorized' }, 403);
      const k = `${m[1]}/${decodeURIComponent(m[2])}`;
      if (method === 'POST') { blobs.set(k, new Uint8Array(await new Response(init!.body as BodyInit).arrayBuffer())); return res({ Key: k }); }
      if (method === 'DELETE') { blobs.delete(k); return res({}); }
      const b = blobs.get(k);
      return b ? res(b) : res({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
    }
    return res({ message: 'not found' }, 404);
  };
  /** Rodinný účet vytvořený v RODINĚ (stejný kód rodiny). */
  const register = async (code: string) => {
    const c = await familyCodeCredentials(code.replace(/-/g, ''));
    const { authSecret } = await deriveSyncKeys(c.email, c.password, ITER);
    users.set(c.email, { id: `user-${users.size + 1}`, secret: authSecret });
  };
  return { fetchFn: fetchFn as typeof fetch, recs, blobs, register, revokeAll: () => tokens.clear() };
}

let n = 0;
async function device(server: ReturnType<typeof fakeSupabase>, code = CODE) {
  n++;
  const db = new DomacnostDB(`dev-${n}`);
  const sdb = new SyncDB(`dev-${n}-sync`);
  await db.open(); await sdb.open();
  const e = new SyncEngine(db, sdb, server.fetchFn, ITER);
  await e.connectWithCode(code);
  return { db, e };
}

describe('synchronizace přes službu RODINY', () => {
  it('kód rodiny dá stejný účet i přihlašovací tajemství jako v RODINĚ', async () => {
    // hodnoty spočítané kódem aplikace RODINA (rodina2026/src/sync/crypto.ts)
    const c = await familyCodeCredentials('ABCD2345EFGH6789JKMN');
    expect(c.email).toBe('rodina-ed164bdb60d6c9ac@rodina.invalid');
    expect((await deriveSyncKeys(c.email, c.password, 1000)).authSecret).toBe('1b69a9012a71bc29f5751a786c272f510a18c36023f1fcac9b9333a6b4da6b65');
  });

  it('iPad nahraje data, iPhone je stáhne a změny putují oběma směry', async () => {
    const s = fakeSupabase(); await s.register(CODE);
    const ipad = await device(s);
    await ipad.db.items.bulkAdd([item('i1', { name: 'Sauna' }), item('i2', { name: 'Vířivka' })]);
    await ipad.db.settings.put({ key: 'lastBackupAt', value: 'jen iPad' });
    await ipad.db.settings.put({ key: 'areasSeeded', value: '1' });
    await ipad.db.files.add({ id: 'f1', blob: new Blob([new Uint8Array(7 * 1024 * 1024).fill(7)]), name: 'navod.pdf', mime: 'application/pdf', size: 7 * 1024 * 1024, createdAt: ts });
    expect(await ipad.e.remoteHasData()).toBe(false);
    await ipad.e.setMeta('mode', 'ready');
    const r1 = await ipad.e.sync();
    expect(r1.filesUp).toBe(1);
    expect(await ipad.e.remoteHasData()).toBe(true);
    // na serveru jen šifrovaná data, pod vlastním jmenným prostorem
    const rows = [...s.recs.values()];
    expect(rows.every((r) => r.tbl.startsWith(NS))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('Sauna');
    expect(rows.some((r) => r.id === 'lastBackupAt')).toBe(false); // nastavení jen pro zařízení
    expect([...s.blobs.keys()]).toEqual(['user-1/domacnost-f1']);
    expect([...s.blobs.values()][0].includes(7)).toBe(true); // zašifrováno (jinak samé sedmičky)
    expect([...s.blobs.values()][0].every((b) => b === 7)).toBe(false);

    const iphone = await device(s);
    await iphone.e.replaceLocal();
    expect((await iphone.db.items.toArray()).map((i) => i.name).sort()).toEqual(['Sauna', 'Vířivka']);
    expect((await iphone.db.files.get('f1'))!.blob.size).toBe(7 * 1024 * 1024);
    expect(await iphone.db.settings.get('lastBackupAt')).toBeUndefined();

    // iPhone změní, iPad smaže jiný záznam
    await iphone.db.items.update('i1', { name: 'Sauna Harvia', updatedAt: '2026-02-01T00:00:00.000Z' });
    await iphone.db.tasks.add({ id: 't1', title: 'Zazimování', frequency: 'yearly', status: 'active', createdAt: ts, updatedAt: ts } as MaintenanceTask);
    await iphone.e.sync();
    await ipad.db.items.delete('i2');
    await ipad.e.sync();
    expect((await ipad.db.items.get('i1'))?.name).toBe('Sauna Harvia');
    expect((await ipad.db.tasks.get('t1'))?.title).toBe('Zazimování');
    await iphone.e.sync();
    expect(await iphone.db.items.get('i2')).toBeUndefined();

    const idle = await iphone.e.sync();
    expect(idle.pushed + idle.pulled).toBe(0);
  });

  it('data RODINY na serveru DOMÁCNOST nečte ani nemění', async () => {
    const s = fakeSupabase(); await s.register(CODE);
    s.recs.set('user-1|items|r1', { uid: 'user-1', tbl: 'items', id: 'r1', ts, deleted: false, payload: 'v1.rodina', seq: 0 });
    s.recs.set('user-1|documents|d1', { uid: 'user-1', tbl: 'documents', id: 'd1', ts, deleted: false, payload: 'v1.rodina', seq: 0 });
    const a = await device(s);
    expect(await a.e.remoteHasData()).toBe(false);
    await a.db.items.add(item('x'));
    await a.e.setMeta('mode', 'ready'); await a.e.sync();
    expect(await a.db.items.get('r1')).toBeUndefined();
    expect(s.recs.get('user-1|items|r1')!.payload).toBe('v1.rodina');
    expect(s.recs.get('user-1|documents|d1')!.payload).toBe('v1.rodina');
    expect(s.recs.has(`user-1|${NS}items|x`)).toBe(true);
  });

  it('souběžná změna: vyhrává novější, starší se nepřepíše', async () => {
    const s = fakeSupabase(); await s.register(CODE);
    const a = await device(s);
    await a.db.items.add(item('x', { name: 'A1' }));
    await a.e.setMeta('mode', 'ready'); await a.e.sync();
    const b = await device(s);
    await b.e.replaceLocal();
    await a.db.items.update('x', { name: 'A2', updatedAt: '2026-03-01T00:00:00.000Z' }); await a.e.sync();
    await b.db.items.update('x', { name: 'B-starší', updatedAt: '2026-02-01T00:00:00.000Z' }); // b ještě nestáhl A2
    await b.e.sync(); // server B odmítne (má novější A2) → b převezme A2
    expect((await b.db.items.get('x'))?.name).toBe('A2');
    await a.e.sync();
    expect((await a.db.items.get('x'))?.name).toBe('A2');
  });

  it('vypršelé přihlášení se samo obnoví, data zůstanou', async () => {
    const s = fakeSupabase(); await s.register(CODE);
    const a = await device(s);
    await a.db.items.add(item('y'));
    await a.e.setMeta('mode', 'ready');
    const acc = await a.e.getMeta<{ session: { expiresAt: number } }>('account');
    await a.e.setMeta('account', { ...acc, session: { ...acc!.session, expiresAt: 0 } });
    s.revokeAll(); // ani obnovovací token neplatí → nové přihlášení odvozeným tajemstvím
    const r = await a.e.sync();
    expect(r.pushed).toBe(1);
    expect(await a.db.items.get('y')).toBeTruthy();
  });

  it('neplatný a špatně opsaný kód', async () => {
    const s = fakeSupabase(); await s.register(CODE);
    const e = new SyncEngine(new DomacnostDB('dev-bad'), new SyncDB('dev-bad-sync'), s.fetchFn, ITER);
    await expect(e.connectWithCode('ZZZZ-2345-EFGH-6789-JKMN')).rejects.toThrow('Neplatný kód rodiny');
    await expect(e.connectWithCode('ABCD-1234')).rejects.toThrow('správný tvar');
    expect(await e.paired()).toBe(false);
  });

  it('odpojení zachová data v zařízení i na serveru', async () => {
    const s = fakeSupabase(); await s.register(CODE);
    const a = await device(s);
    await a.db.items.add(item('z'));
    await a.e.setMeta('mode', 'ready'); await a.e.sync();
    await a.e.unpair();
    expect(await a.e.paired()).toBe(false);
    expect(await a.db.items.get('z')).toBeTruthy();
    expect(s.recs.size).toBeGreaterThan(0);
  });
});
