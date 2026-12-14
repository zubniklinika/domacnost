import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, CloudOff, Link2, Loader2, RefreshCw, Unlink } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Field, Sheet, TextInput, useUI } from '../components/ui';
import { db } from '../db/db';
import { engine, findRodinaConnection, onSyncChange, syncNow, syncUi } from '../lib/sync';

const ago = (iso?: string | null) => {
  if (!iso) return 'zatím nikdy';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'právě teď';
  if (s < 3600) return `před ${Math.round(s / 60)} min`;
  return new Date(iso).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export function useSyncUi() {
  return useSyncExternalStore(onSyncChange, () => `${syncUi.busy}|${syncUi.text}|${syncUi.error ?? ''}`);
}

type Found = Awaited<ReturnType<typeof findRodinaConnection>>;

/** Nastavení → Synchronizace iPad ↔ iPhone (přes šifrovanou synchronizaci aplikace RODINA). */
export function SyncSettings() {
  const { toast, confirm } = useUI();
  useSyncUi();
  const meta = useLiveQuery(async () => Object.fromEntries((await engine.sdb.meta.toArray()).map((m) => [m.key, m.value]))) as Record<string, unknown> | undefined;
  const localCount = useLiveQuery(async () => (await db.items.count()) + (await db.tasks.count()) + (await db.documents.count()) + (await db.services.count())) ?? 0;
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [byPassword, setByPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [choice, setChoice] = useState(false);
  const [found, setFound] = useState<Found>(null);

  const paired = !!meta?.account;
  const mode = meta?.mode as string | undefined;
  useEffect(() => { if (!paired) findRodinaConnection().then(setFound); }, [paired]);

  /** Po propojení: server prázdný → nahrát; tady prázdno → stáhnout; data na obou místech → zeptat se. */
  const firstSync = async () => {
    setBusy('Zjišťuji data na serveru…');
    const remote = await engine.remoteHasData();
    if (!remote) await start('upload');
    else if (localCount === 0) await start('replace');
    else setChoice(true);
  };

  const connect = async (how: () => Promise<void>) => {
    setBusy('Propojuji…');
    try {
      await how();
      setCode(''); setPassword('');
      await firstSync();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  const start = async (how: 'upload' | 'replace' | 'merge') => {
    setChoice(false);
    setBusy(how === 'replace' ? 'Stahuji data…' : 'Odesílám data…');
    try {
      if (how === 'replace') await engine.replaceLocal((t) => setBusy(t));
      else { await engine.setMeta('mode', 'ready'); await engine.sync((t) => setBusy(t)); }
      toast('Synchronizace zapnuta');
      if (how === 'replace') setTimeout(() => location.reload(), 500);
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); }
  };

  const unpair = async () => {
    if (!(await confirm({ title: 'Odpojit synchronizaci?', message: 'Data v tomto zařízení zůstanou, jen se přestanou synchronizovat. Na serveru zůstanou také.', confirmLabel: 'Odpojit' }))) return;
    await engine.unpair(); toast('Synchronizace odpojena');
  };

  if (!paired || mode === 'new') {
    return (
      <div className="card-pad space-y-3">
        <div className="flex items-start gap-3">
          <Link2 size={20} className="text-ios-blue mt-0.5 shrink-0" />
          <div className="text-[14px] text-ios-label/80 min-w-0">
            Data se samy synchronizují mezi iPadem a iPhonem – stejně jako v aplikaci <b>RODINA</b> a <b>stejným kódem rodiny</b>. Vše se šifruje přímo v zařízení; data DOMÁCNOSTI jsou od dat RODINY oddělená.
          </div>
        </div>

        {found && !byPassword && (
          <div className="rounded-2xl bg-ios-green/10 p-3 space-y-2">
            <div className="text-[14px]"><b>RODINA je v tomto zařízení propojená.</b> DOMÁCNOST může použít stejné propojení – nic nemusíte zadávat.</div>
            <button className="btn-primary w-full" disabled={!!busy} onClick={() => connect(() => engine.connectFromRodina(found))}>
              {busy ? <><Loader2 size={17} className="animate-spin" /> {busy}</> : <><Link2 size={17} /> Propojit stejně jako RODINU</>}
            </button>
          </div>
        )}

        {byPassword ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="E-mail rodinného účtu"><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" inputMode="email" /></Field>
            <Field label="Heslo"><TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
          </div>
        ) : (
          <Field label={found ? 'Nebo vložte kód rodiny' : 'Kód rodiny (stejný jako v RODINĚ)'}>
            <TextInput value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) void connect(() => engine.connectWithCode(code)); }}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} className="font-mono" />
          </Field>
        )}
        <button className={found && !byPassword ? 'btn-secondary' : 'btn-primary'} disabled={!!busy || (byPassword ? !email.trim() || !password : !code.trim())}
          onClick={() => connect(() => (byPassword ? engine.connectWithPassword(email, password) : engine.connectWithCode(code)))}>
          {busy && !found ? <><Loader2 size={17} className="animate-spin" /> {busy}</> : <><Link2 size={17} /> Propojit</>}
        </button>
        <div><button className="text-[13px] text-ios-blue" onClick={() => setByPassword(!byPassword)}>{byPassword ? 'Propojit kódem rodiny' : 'Jiný účet (e-mail a heslo)'}</button></div>

        <Sheet open={choice} onClose={() => setChoice(false)} title="Data jsou na obou místech">
          <div className="space-y-3 text-[14px]">
            <p>Na serveru už jsou data DOMÁCNOSTI z jiného zařízení a v tomto zařízení jsou také vlastní data ({localCount} položek, úkolů a dokumentů).</p>
            <button className="w-full text-left card-pad border-2 border-ios-blue/40" onClick={() => start('replace')}>
              <div className="font-semibold">Stáhnout data z druhého zařízení</div>
              <div className="text-ios-gray text-[13px]">Data v tomto zařízení se nahradí. Data v tomto zařízení si předem zazálohujte.</div>
            </button>
            <button className="w-full text-left card-pad" onClick={() => start('merge')}>
              <div className="font-semibold">Sloučit s daty v tomto zařízení</div>
              <div className="text-ios-gray text-[13px]">Záznamy z obou míst se spojí. Pokud jste na obou zařízeních zadávali stejné věci zvlášť, budou dvakrát.</div>
            </button>
            <button className="btn-secondary w-full" onClick={async () => { setChoice(false); await engine.unpair(); }}>Zrušit</button>
          </div>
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
          <div className="font-semibold">{meta?.revoked ? 'Propojení vypršelo – propojte zařízení znovu' : syncUi.busy ? (syncUi.text || 'Synchronizuji…') : 'Synchronizace zapnutá'}</div>
          <div className="text-ios-gray break-words">Poslední synchronizace {ago(meta?.lastSyncAt as string)}</div>
          {error && !syncUi.busy && <div className="text-ios-orange break-words">Naposledy se nepodařilo: {error}. Zkusí se to znovu automaticky.</div>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {!meta?.revoked && <button className="btn-primary" disabled={syncUi.busy} onClick={async () => { const r = await syncNow(); if (r) toast(`Hotovo · odesláno ${r.pushed}, staženo ${r.pulled}`); else if (syncUi.error) toast(syncUi.error, 'error'); }}>
          <RefreshCw size={17} /> Synchronizovat teď
        </button>}
        {meta?.revoked
          ? <button className="btn-primary" onClick={() => engine.unpair()}><Link2 size={17} /> Propojit znovu</button>
          : <button className="btn-secondary" onClick={unpair}><Unlink size={17} /> Odpojit</button>}
      </div>
      <div className="text-[12px] text-ios-gray">Změny se odesílají automaticky pár sekund po úpravě, při otevření aplikace a každou minutu. Offline se data ukládají v zařízení a odešlou se po připojení.</div>
      {busy && <div className="text-[13px] text-ios-blue">{busy}</div>}
    </div>
  );
}
