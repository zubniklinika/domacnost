import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, CloudOff, ExternalLink, Link2, Loader2, RefreshCw, Smartphone, Unlink } from 'lucide-react';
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
  const localCount = useLiveQuery(async () => (await db.items.count()) + (await db.tasks.count()) + (await db.documents.count()) + (await db.services.count())) ?? 0;
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [need2fa, setNeed2fa] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const [byPassword, setByPassword] = useState(false);
  const [invite, setInvite] = useState<{ code: string; until: string } | null>(null);
  const [name, setName] = useState(defaultDeviceName());
  const [busy, setBusy] = useState<string | null>(null);
  const [choice, setChoice] = useState<Status | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [advanced, setAdvanced] = useState(false);

  const paired = !!meta?.token;
  const mode = meta?.mode as string | undefined;
  useEffect(() => { if (meta?.server) setServer(String(meta.server)); }, [meta?.server]);
  useEffect(() => { if (paired && mode === 'ready') engine.status().then(setStatus).catch(() => {}); }, [paired, mode, meta?.lastSyncAt]);

  const login = async () => {
    if (!email.trim() || !password) return toast('Zadejte e-mail a heslo z RODINY', 'error');
    if (need2fa && code.trim().length < 6) return toast('Zadejte ověřovací kód', 'error');
    setBusy('Přihlašuji…');
    try {
      const r = await engine.login(server, email, password, need2fa ? code : undefined, name.trim() || defaultDeviceName());
      if ('need2fa' in r) { setNeed2fa(true); return; }
      setPassword(''); setCode(''); setNeed2fa(false);
      await firstSync();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  const pair = async () => {
    if (pairCode.replace(/[^a-z0-9]/gi, '').length < 8) return toast('Opište 8místný kód z RODINY', 'error');
    setBusy('Připojuji…');
    try {
      await engine.pair(server, pairCode, name.trim() || defaultDeviceName());
      setPairCode('');
      await firstSync();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  /** RODINA prázdná → nahrát; tady prázdno → stáhnout; data na obou místech → zeptat se. */
  const firstSync = async () => {
    const st = await engine.status();
    if (st.records === 0) await start('upload');
    else if (localCount === 0) await start('replace');
    else setChoice(st);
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
            Data se samy synchronizují mezi iPadem a iPhonem přes vaši aplikaci <b>RODINA</b>. Jsou tam uložená šifrovaně.
            {!byPassword && (
              <ul className="mt-2 space-y-1.5 text-ios-gray">
                <li><b className="text-ios-label">Synchronizace už běží na jiném zařízení?</b> Tam v Nastavení klepněte na <i>Připojit další zařízení</i> a kód opište sem.</li>
                <li><b className="text-ios-label">Připojujete první zařízení?</b> Klepněte na <i>Získat kód v RODINĚ</i>, přihlaste se a kód opište sem.</li>
              </ul>
            )}
          </div>
        </div>
        {byPassword ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="E-mail z RODINY"><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" inputMode="email" /></Field>
            <Field label="Heslo z RODINY"><TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" onKeyDown={(e) => { if (e.key === 'Enter') login(); }} /></Field>
            {need2fa && <Field label="Ověřovací kód z aplikace"><TextInput value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" autoFocus /></Field>}
          </div>
        ) : (
          <Field label="Kód z RODINY"><TextInput value={pairCode} onChange={(e) => setPairCode(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === 'Enter') pair(); }} placeholder="XXXX-XXXX" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} className="font-mono tracking-widest text-[20px]" /></Field>
        )}
        {advanced ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Název zařízení"><TextInput value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Adresa RODINY"><TextInput value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" /></Field>
          </div>
        ) : <button className="text-[13px] text-ios-blue" onClick={() => setAdvanced(true)}>Další možnosti…</button>}
        <button className="btn-primary" disabled={!!busy} onClick={byPassword ? login : pair}>{busy ? <><Loader2 size={17} className="animate-spin" /> {busy}</> : <><Link2 size={17} /> {byPassword ? 'Přihlásit se' : 'Připojit'}</>}</button>
        {!byPassword && <a className="btn-secondary" href={`${server.replace(/\/$/, '')}/housing/domacnost`} target="_blank" rel="noopener"><ExternalLink size={17} /> Získat kód v RODINĚ</a>}
        <div><button className="text-[13px] text-ios-blue" onClick={() => setByPassword(!byPassword)}>{byPassword ? 'Připojit kódem z RODINY' : 'Raději se přihlásit e-mailem a heslem z RODINY'}</button></div>

        <Sheet open={!!choice} onClose={() => setChoice(null)} title="Data jsou na obou místech">
          {choice && (
            <div className="space-y-3 text-[14px]">
              <p>V RODINĚ je {choice.records} záznamů a {choice.files} souborů ({fmtBytes(choice.filesSize)}) z jiného zařízení. V tomto zařízení jsou také vlastní data ({localCount} položek, úkolů a dokumentů).</p>
              <button className="w-full text-left card-pad border-2 border-ios-blue/40" onClick={() => start('replace')}>
                <div className="font-semibold">Stáhnout data z RODINY</div>
                <div className="text-ios-gray text-[13px]">Data v tomto zařízení se nahradí daty z RODINY. Data v tomto zařízení si předem zazálohujte.</div>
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
          <div className="font-semibold">{meta?.revoked ? 'Zařízení bylo v RODINĚ odpojeno – přihlaste se znovu' : syncUi.busy ? (syncUi.text || 'Synchronizuji…') : 'Synchronizace zapnutá'}</div>
          <div className="text-ios-gray break-words">
            {String(meta?.device ?? '')} · {String(meta?.user ?? '')} · poslední synchronizace {ago(meta?.lastSyncAt as string)}
          </div>
          {status && <div className="text-ios-gray">V RODINĚ: {status.records} záznamů, {status.files} souborů ({fmtBytes(status.filesSize)})</div>}
          {error && !syncUi.busy && <div className="text-ios-orange break-words">Naposledy se nepodařilo: {error}. Zkusí se to znovu automaticky.</div>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {!meta?.revoked && <button className="btn-primary" disabled={syncUi.busy} onClick={async () => { const r = await syncNow(); if (r) toast(`Hotovo · odesláno ${r.pushed}, staženo ${r.pulled}`); else if (syncUi.error) toast(syncUi.error, 'error'); }}>
          <RefreshCw size={17} /> Synchronizovat teď
        </button>}
        {meta?.revoked
          ? <button className="btn-primary" onClick={async () => { await engine.unpair(); setStatus(null); }}><Link2 size={17} /> Přihlásit znovu</button>
          : <button className="btn-secondary" onClick={unpair}><Unlink size={17} /> Odpojit</button>}
      </div>
      {!meta?.revoked && (invite ? (
        <div className="rounded-2xl bg-ios-bg p-4 text-center space-y-1">
          <div className="text-[13px] text-ios-gray">Kód pro další zařízení</div>
          <div className="font-mono text-[32px] font-bold tracking-[0.12em] select-all break-all" aria-live="polite">{invite.code}</div>
          <div className="text-[13px] text-ios-gray">Na druhém zařízení otevřete DOMÁCNOST → Nastavení a zálohy → Synchronizace přes RODINU a kód opište. Platí do {new Date(invite.until).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}, jen jednou.</div>
        </div>
      ) : (
        <button className="btn-secondary w-full" disabled={!!busy} onClick={async () => { setBusy('Vytvářím kód…'); try { setInvite(await engine.invite()); } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); } }}>
          <Smartphone size={17} /> Připojit další zařízení
        </button>
      ))}
      <div className="text-[12px] text-ios-gray">Změny se odesílají automaticky pár sekund po úpravě, při otevření aplikace a každou minutu. Offline se data ukládají v zařízení a odešlou se po připojení.</div>
      {busy && <div className="text-[13px] text-ios-blue">{busy}</div>}
    </div>
  );
}
