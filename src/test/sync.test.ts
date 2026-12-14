// @vitest-environment node
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DomacnostDB } from '../db/db';
import type { Item, MaintenanceTask } from '../db/types';
import { SyncDB, SyncEngine } from '../lib/sync';

const ts = '2026-01-01T00:00:00.000Z';
const item = (id: string, o: Partial<Item> = {}): Item => ({ id, name: id, createdAt: ts, updatedAt: ts, archived: 0, ...o } as Item);

/** Server RODINY v paměti – stejná pravidla jako app/api/domacnost-sync. */
function fakeServer() {
  let seq = 0;
  const recs = new Map<string, { t: string; id: string; d: unknown; del: boolean; ts: string; seq: number }>();
  const files = new Map<string, { parts: (Uint8Array | null)[]; size: number }>();
  const tokens = new Set<string>();
  const codes = new Set(['ABCD2345']);
  const res = (body: unknown, status = 200) => new Response(body instanceof Uint8Array ? new Blob([body as BlobPart]) : JSON.stringify(body), { status });
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/api/domacnost-sync/', '');
    if (path === 'pair') {
      const b = JSON.parse(String(init!.body));
      if (!codes.delete(b.code.toUpperCase().replace(/[^A-Z0-9]/g, ''))) return res({ error: 'Kód neplatí.' }, 400);
      const token = `hs_${Math.random().toString(36).slice(2)}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`;
      tokens.add(token);
      return res({ token, user: 'Petr' });
    }
    if (path === 'login') {
      const b = JSON.parse(String(init!.body));
      if (b.email !== 'petr@rodina.cz' || b.password !== 'Heslo123456!') return res({ error: 'Nesprávný e-mail nebo heslo.' }, 401);
      const token = `hs_${Math.random().toString(36).slice(2)}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`;
      tokens.add(token);
      return res({ token, user: 'Petr' });
    }
    const auth = (init?.headers as Record<string, string>)?.Authorization?.slice(7);
    if (!auth || !tokens.has(auth)) return res({ error: 'Odpojeno' }, 401);
    if (path === 'invite') { const c = 'INVT' + String(Math.floor(Math.random() * 9000) + 1000); codes.add(c); return res({ code: c.slice(0, 4) + '-' + c.slice(4), until: new Date(Date.now() + 600000).toISOString() }); }
    if (path === 'logout') { tokens.delete(auth); return res({ ok: true }); }
    if (path === 'status') return res({ records: [...recs.values()].filter((r) => !r.del).length, lastSeq: seq, device: 'x', user: 'Petr', files: files.size, filesSize: 0 });
    if (path === 'changes') {
      const since = Number(url.searchParams.get('since')), limit = Number(url.searchParams.get('limit'));
      const all = [...recs.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
      const page = all.slice(0, limit);
      return res({ changes: page.map((r) => ({ t: r.t, id: r.id, d: r.del ? null : JSON.parse(JSON.stringify(r.d)), del: r.del, ts: r.ts, seq: r.seq })), last: page.length ? page[page.length - 1].seq : since, more: all.length > limit });
    }
    if (path === 'push') {
      const { changes } = JSON.parse(String(init!.body));
      for (const c of changes) {
        const k = `${c.t}:${c.id}`;
        const ex = recs.get(k);
        if (ex && c.ts < ex.ts) continue;
        recs.set(k, { t: c.t, id: c.id, d: c.d, del: c.del, ts: c.ts, seq: ++seq });
        if (c.del && c.t === 'files') files.delete(c.id);
      }
      return res({ applied: changes.length });
    }
    if (path.startsWith('files/')) {
      const id = decodeURIComponent(path.slice(6));
      if (init?.method === 'PUT') {
        const part = Number(url.searchParams.get('part')), parts = Number(url.searchParams.get('parts'));
        const f = files.get(id) ?? { parts: Array(parts).fill(null), size: Number(url.searchParams.get('size')) };
        f.parts[part] = new Uint8Array(init.body as ArrayBuffer);
        files.set(id, f);
        return res({ ok: true });
      }
      const f = files.get(id);
      if (!f || f.parts.some((p) => !p)) return res({ error: 'není' }, 404);
      const p = url.searchParams.get('part');
      return p === null ? res({ parts: f.parts.length, size: f.size }) : res(f.parts[Number(p)]!);
    }
    return res({ error: 'nenalezeno' }, 404);
  };
  return { fetchFn: fetchFn as typeof fetch, recs, files, revokeAll: () => tokens.clear() };
}

let n = 0;
async function device(server: ReturnType<typeof fakeServer>) {
  n++;
  const db = new DomacnostDB(`dev-${n}`);
  const sdb = new SyncDB(`dev-${n}-sync`);
  await db.open(); await sdb.open();
  const e = new SyncEngine(db, sdb, server.fetchFn);
  expect(await e.login('http://rodina.test', 'petr@rodina.cz', 'Heslo123456!', undefined, `zařízení ${n}`)).toEqual({ ok: true });
  expect(JSON.stringify(await sdb.meta.toArray())).not.toContain('Heslo123456!');
  return { db, e };
}

describe('synchronizace přes RODINU', () => {
  it('iPad nahraje data, iPhone je stáhne a změny putují oběma směry', async () => {
    const s = fakeServer();
    const ipad = await device(s);
    await ipad.db.items.bulkAdd([item('i1', { name: 'Sauna' }), item('i2', { name: 'Vířivka' })]);
    await ipad.db.settings.put({ key: 'lastBackupAt', value: 'jen iPad' });
    await ipad.db.settings.put({ key: 'areasSeeded', value: '1' });
    await ipad.db.files.add({ id: 'f1', blob: new Blob([new Uint8Array(7 * 1024 * 1024).fill(7)]), name: 'navod.pdf', mime: 'application/pdf', size: 7 * 1024 * 1024, createdAt: ts });
    expect((await ipad.e.status()).records).toBe(0);
    await ipad.e.setMeta('mode', 'ready');
    const r1 = await ipad.e.sync();
    expect(r1.filesUp).toBe(1);
    expect(s.files.get('f1')!.parts.length).toBe(3);
    expect(s.recs.has('settings:lastBackupAt')).toBe(false); // nastavení jen pro zařízení

    const iphone = await device(s);
    await iphone.db.items.add(item('default', { name: 'výchozí z iPhonu' }));
    await iphone.e.replaceLocal();
    expect((await iphone.db.items.toArray()).map((i) => i.name).sort()).toEqual(['Sauna', 'Vířivka']);
    expect((await iphone.db.files.get('f1'))!.blob.size).toBe(7 * 1024 * 1024);
    expect(await iphone.db.settings.get('lastBackupAt')).toBeUndefined();

    // iPhone změní, iPad smaže jiný záznam
    await iphone.db.items.update('i1', { name: 'Sauna Harvia', updatedAt: '2026-02-01' });
    await iphone.db.tasks.add({ id: 't1', title: 'Zazimování', frequency: 'yearly', status: 'active', createdAt: ts, updatedAt: ts } as MaintenanceTask);
    await iphone.e.sync();
    await ipad.db.items.delete('i2');
    await ipad.e.sync();
    expect((await ipad.db.items.get('i1'))?.name).toBe('Sauna Harvia');
    expect((await ipad.db.tasks.get('t1'))?.title).toBe('Zazimování');
    await iphone.e.sync();
    expect(await iphone.db.items.get('i2')).toBeUndefined();

    // nic nového → nic se neodesílá
    const idle = await iphone.e.sync();
    expect(idle.pushed + idle.pulled).toBe(0);
  });

  it('neodeslaná místní změna se nepřepíše starší verzí ze serveru', async () => {
    const s = fakeServer();
    const a = await device(s);
    await a.db.items.add(item('x', { name: 'A1' }));
    await a.e.setMeta('mode', 'ready'); await a.e.sync();
    const b = await device(s);
    await b.e.replaceLocal();
    await a.db.items.update('x', { name: 'A2' }); await a.e.sync();
    await b.db.items.update('x', { name: 'B-novější' }); // b ještě nestáhl A2
    await b.e.sync(); // odešle svou (novější) a A2 při stahování přeskočí
    expect((await b.db.items.get('x'))?.name).toBe('B-novější');
    await a.e.sync();
    expect((await a.db.items.get('x'))?.name).toBe('B-novější');
  });

  it('odpojené zařízení hlásí chybu a data zůstanou', async () => {
    const s = fakeServer();
    const a = await device(s);
    await a.db.items.add(item('y'));
    await a.e.setMeta('mode', 'ready');
    s.revokeAll();
    await expect(a.e.sync()).rejects.toThrow();
    expect(await a.e.getMeta('revoked')).toBe(true);
    expect(await a.db.items.get('y')).toBeTruthy();
  });

  it('odhlášení zneplatní klíč i v RODINĚ', async () => {
    const s = fakeServer();
    const a = await device(s);
    const token = await a.e.getMeta<string>('token');
    await a.e.unpair();
    expect(await a.e.paired()).toBe(false);
    const r = await s.fetchFn('http://rodina.test/api/domacnost-sync/status', { headers: { Authorization: `Bearer ${token}` } });
    expect(r.status).toBe(401);
  });

  it('připojení kódem z RODINY (jen jednou)', async () => {
    const s = fakeServer();
    const a = await device(s);
    await a.db.items.put({ id: 'k', name: 'Kotel' } as never); await a.e.sync();
    const db = new DomacnostDB('dev-kod'); const sdb = new SyncDB('dev-kod-sync'); await db.open(); await sdb.open();
    const e = new SyncEngine(db, sdb, s.fetchFn);
    await e.pair('http://rodina.test', 'abcd-2345', 'iPhone');
    await e.replaceLocal();
    expect(await db.items.get('k')).toBeTruthy();
    const e2 = new SyncEngine(new DomacnostDB('dev-kod2'), new SyncDB('dev-kod2-sync'), s.fetchFn);
    await expect(e2.pair('http://rodina.test', 'ABCD-2345', 'x')).rejects.toThrow('Kód neplatí.');
  });

  it('iPad vytvoří kód pro iPhone', async () => {
    const s = fakeServer();
    const ipad = await device(s);
    await ipad.db.items.put({ id: 'p', name: 'Pračka' } as never); await ipad.e.sync();
    const { code } = await ipad.e.invite();
    const db = new DomacnostDB('dev-inv'); const sdb = new SyncDB('dev-inv-sync'); await db.open(); await sdb.open();
    const e = new SyncEngine(db, sdb, s.fetchFn);
    await e.pair('http://rodina.test', code, 'iPhone');
    await e.replaceLocal();
    expect(await db.items.get('p')).toBeTruthy();
  });

  it('chybné heslo', async () => {
    const s = fakeServer();
    const db = new DomacnostDB('dev-bad'); const sdb = new SyncDB('dev-bad-sync');
    const e = new SyncEngine(db, sdb, s.fetchFn);
    await expect(e.login('http://rodina.test', 'petr@rodina.cz', 'spatne', undefined, 'x')).rejects.toThrow('Nesprávný e-mail nebo heslo.');
    expect(await e.paired()).toBe(false);
  });
});
