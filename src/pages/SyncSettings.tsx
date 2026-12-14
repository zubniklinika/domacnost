import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, CloudOff, Link2, Loader2, RefreshCw, Unlink } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Field, Sheet, TextInput, useUI } from '../components/ui';
import { db } from '../db/db';
import { fmtBytes } from '../lib/format';
import { DEFAULT_SERVER, engine, onSyncChange, syncNow, syncUi, type Status } from '../lib/sync';

const ago = (iso?: string | null) => {
  if (!iso) return 'zatím nikdy';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'právě teď';
  if (s < 3600) return `před ${Math.round(s / 60)} min`;
  return new Date(iso).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
};
export const defaultDeviceName = () => {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  return 'Počítač';
};

export function useSyncUi() {
  return useSyncExternalStore(onSyncChange, () => `${syncUi.busy}|${syncUi.text}|${syncUi.error ?? ''}`);
}

/** Nastavení → Synchronizace přes RODINU. */
export function SyncSettings() {
  const { toast, confirm } = useUI();
  useSyncUi();
  const meta = useLiveQuery(async () => Object.fromEntries((await engine.sdb.meta.toArray()).map((m) => [m.key, m.value]))) as Record<string, unknown> | undefined;
  const localCount = useLiveQuery(async () => (await db.items.count()) + (await db.tasks.count())) ?? 0;
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [code, setCode] = useState('');
  const [name, setName] = useState(defaultDeviceName());
  const [busy, setBusy] = useState<string | null>(null);
  const [choice, setChoice] = useState<Status | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [advanced, setAdvanced] = useState(false);

  const paired = !!meta?.token;
  const mode = meta?.mode as string | undefined;
  useEffect(() => { if (meta?.server) setServer(String(meta.server)); }, [meta?.server]);
  useEffect(() => { if (paired && mode === 'ready') engine.status().then(setStatus).catch(() => {}); }, [paired, mode, meta?.lastSyncAt]);

  const pair = async () => {
    if (code.replace(/[^a-z0-9]/gi, '').length < 8) return toast('Zadejte 8místný kód z RODINY', 'error');
    setBusy('Připojuji…');
    try {
      await engine.pair(server, code, name.trim() || defaultDeviceName());
      const st = await engine.status();
      setCode('');
      if (st.records === 0) await start('upload');
      else setChoice(st);
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  /** První synchronizace: nahrát (RODINA je prázdná), stáhnout (nahradit data v zařízení) nebo sloučit. */
  const start = async (how: 'upload' | 'replace' | 'merge') => {
    setChoice(null);
    setBusy(how === 'replace' ? 'Stahuji data z RODINY…' : 'Odesílám data do RODINY…');
    try {
      if (how === 'replace') await engine.replaceLocal((t) => setBusy(t));
      else { await engine.setMeta('mode', 'ready'); await engine.sync((t) => setBusy(t)); }
      toast('Synchronizace zapnuta');
      if (how === 'replace') setTimeout(() => location.reload(), 500);
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  const unpair = async () => {
    if (!(await confirm({ title: 'Odpojit synchronizaci?', message: 'Data v tomto zařízení zůstanou, jen se přestanou synchronizovat. V RODINĚ zůstanou také.', confirmLabel: 'Odpojit' }))) return;
    await engine.unpair(); setStatus(null); toast('Synchronizace odpojena');
  };

  if (!paired || mode === 'new') {
    return (
      <div className="card-pad space-y-3">
        <div className="flex items-start gap-3">
          <Link2 size={20} className="text-ios-blue mt-0.5 shrink-0" />
          <div className="text-[14px] text-ios-label/80 min-w-0">
            Data se mohou automaticky synchronizovat mezi iPadem a iPhonem přes vaši aplikaci <b>RODINA</b>. Jsou tam uložená šifrovaně a oddělená od dat RODINY.
            <ol className="list-decimal pl-5 mt-2 space-y-0.5 text-ios-gray">
              <li>V RODINĚ otevřete Inventář → ikona synchronizace → <i>Připojit zařízení</i>.</li>
              <li>Opište kód sem. Každé zařízení se připojuje zvlášť.</li>
            </ol>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Párovací kód"><TextInput value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX" autoCapitalize="characters" autoComplete="off" className="font-mono tracking-widest" /></Field>
          <Field label="Název zařízení"><TextInput value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
        {advanced
          ? <Field label="Adresa RODINY"><TextInput value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" /></Field>
          : <button className="text-[13px] text-ios-blue" onClick={() => setAdvanced(true)}>Jiná adresa RODINY…</button>}
        <button className="btn-primary" disabled={!!busy} onClick={pair}>{busy ? <><Loader2 size={17} className="animate-spin" /> {busy}</> : <><Link2 size={17} /> Připojit</>}</button>

        <Sheet open={!!choice} onClose={() => setChoice(null)} title="V RODINĚ už data jsou">
          {choice && (
            <div className="space-y-3 text-[14px]">
              <p>V RODINĚ je {choice.records} záznamů a {choice.files} souborů ({fmtBytes(choice.filesSize)}) z jiného zařízení. V tomto zařízení je {localCount} položek a úkolů.</p>
              <button className="w-full text-left card-pad border-2 border-ios-blue/40" onClick={() => start('replace')}>
                <div className="font-semibold">Stáhnout data z RODINY {localCount === 0 ? '(doporučeno)' : ''}</div>
                <div className="text-ios-gray text-[13px]">Data v tomto zařízení se nahradí daty z RODINY. Vhodné pro druhé zařízení{localCount > 0 ? ' – data v tomto zařízení si předem zazálohujte' : ''}.</div>
              </button>
              <button className="w-full text-left card-pad" onClick={() => start('merge')}>
                <div className="font-semibold">Sloučit s daty v tomto zařízení</div>
                <div className="text-ios-gray text-[13px]">Záznamy z obou míst se spojí. Pokud jste na obou zařízeních zadávali stejné věci zvlášť, budou dvakrát.</div>
              </button>
              <button className="btn-secondary w-full" onClick={async () => { setChoice(null); await engine.unpair(); }}>Zrušit</button>
            </div>
          )}
        </Sheet>
      </div>
    );
  }

  const error = syncUi.error ?? (meta?.lastError as string | null);
  return (
    <div className="card-pad space-y-3">
      <div className="flex items-start gap-3">
        {syncUi.busy ? <Loader2 size={20} className="text-ios-blue mt-0.5 shrink-0 animate-spin" />
          : error ? <CloudOff size={20} className="text-ios-orange mt-0.5 shrink-0" />
          : <CheckCircle2 size={20} className="text-ios-green mt-0.5 shrink-0" />}
        <div className="min-w-0 text-[14px]">
          <div className="font-semibold">{meta?.revoked ? 'Zařízení bylo v RODINĚ odpojeno' : syncUi.busy ? (syncUi.text || 'Synchronizuji…') : 'Synchronizace zapnutá'}</div>
          <div className="text-ios-gray break-words">
            {String(meta?.device ?? '')} · {String(meta?.user ?? '')} · poslední synchronizace {ago(meta?.lastSyncAt as string)}
          </div>
          {status && <div className="text-ios-gray">V RODINĚ: {status.records} záznamů, {status.files} souborů ({fmtBytes(status.filesSize)})</div>}
          {error && !syncUi.busy && <div className="text-ios-orange break-words">Naposledy se nepodařilo: {error}. Zkusí se to znovu automaticky.</div>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={syncUi.busy || !!meta?.revoked} onClick={async () => { const r = await syncNow(); if (r) toast(`Hotovo · odesláno ${r.pushed}, staženo ${r.pulled}`); else if (syncUi.error) toast(syncUi.error, 'error'); }}>
          <RefreshCw size={17} /> Synchronizovat teď
        </button>
        <button className="btn-secondary" onClick={unpair}><Unlink size={17} /> Odpojit</button>
      </div>
      <div className="text-[12px] text-ios-gray">Změny se odesílají automaticky pár sekund po úpravě, při otevření aplikace a každou minutu. Offline se data ukládají v zařízení a odešlou se po připojení.</div>
      {busy && <div className="text-[13px] text-ios-blue">{busy}</div>}
    </div>
  );
}
