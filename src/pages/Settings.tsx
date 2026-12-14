import { CheckCircle2, Download, HardDrive, Info, Lock, Share, ShieldCheck, Upload, Wand2, AlertTriangle, Images } from 'lucide-react';
import { SyncSettings } from './SyncSettings';
import { engine } from '../lib/sync';
import { useLiveQuery as useLQ } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Field, KeyVal, List, Page, PageHeader, Section, Sheet, TextInput, useUI } from '../components/ui';
import { db, DB_NAME, SCHEMA_VERSION } from '../db/db';
import { seedHouseDevices } from '../db/seed';
import {
  APP_VERSION, BackupError, createBackup, exportMedia, parseBackup, readManifest, restoreBackup, saveFile, shareFile,
  type BackupManifest, type ParsedBackup,
} from '../lib/backup';
import { WrongPasswordError } from '../lib/crypto';
import { fmtBytes, fmtDate } from '../lib/format';
import { useSetting } from '../lib/hooks';
import { RodinaImport } from './RodinaImport';
import { checkIntegrity, getStorageInfo, repairIntegrity, requestPersistence, type IntegrityIssue, type StorageInfo } from '../lib/storage';

const TABLE_LABELS: Record<string, string> = {
  rooms: 'Místnosti', categories: 'Kategorie', items: 'Položky inventáře', valuations: 'Ocenění', tasks: 'Úkoly údržby',
  taskLogs: 'Záznamy údržby', services: 'Servisní záznamy', contacts: 'Kontakty', documents: 'Dokumenty', files: 'Soubory', activity: 'Aktivity', settings: 'Nastavení', buyerLists: 'Soupisy pro kupce', areas: 'Oblasti údržby',
};

export default function Settings() {
  const { toast, confirm } = useUI();
  const lastBackup = useSetting<string>('lastBackupAt');
  const syncOn = !!useLQ(async () => (await engine.sdb.meta.get('token'))?.value);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [issues, setIssues] = useState<IntegrityIssue[] | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  // export
  const [exportOpen, setExportOpen] = useState(false);
  const [encrypt, setEncrypt] = useState(false);
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [result, setResult] = useState<{ blob: Blob; filename: string; manifest: BackupManifest } | null>(null);
  // import
  const fileRef = useRef<HTMLInputElement>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importManifest, setImportManifest] = useState<BackupManifest | null>(null);
  const [importPw, setImportPw] = useState('');
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [importErr, setImportErr] = useState('');

  const refreshStorage = () => getStorageInfo().then(setStorage);
  useEffect(() => { refreshStorage(); }, []);

  const doExport = async () => {
    if (encrypt) {
      if (pw.length < 8) return toast('Heslo musí mít alespoň 8 znaků', 'error');
      if (pw !== pw2) return toast('Hesla se neshodují', 'error');
    }
    try {
      setProgress('Připravuji zálohu…');
      const r = await createBackup(encrypt ? pw : undefined, (m) => setProgress(m));
      setResult(r);
      refreshStorage();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setProgress(null); }
  };

  const onPickImport = async (f?: File) => {
    if (!f) return;
    setImportErr(''); setParsed(null); setImportPw('');
    try {
      const m = await readManifest(f);
      setImportFile(f); setImportManifest(m);
      if (!m.encrypted) await verify(f, undefined);
    } catch (e) { toast((e as Error).message, 'error'); }
    if (fileRef.current) fileRef.current.value = '';
  };

  const verify = async (f: File, password?: string) => {
    setImportErr('');
    try {
      setProgress('Kontroluji zálohu…');
      setParsed(await parseBackup(f, password, (m) => setProgress(m)));
    } catch (e) {
      setImportErr(e instanceof WrongPasswordError || e instanceof BackupError ? e.message : `Chyba: ${(e as Error).message}`);
    } finally { setProgress(null); }
  };

  const doRestore = async () => {
    if (!parsed) return;
    const bad = parsed.integrity.failed.length + parsed.integrity.missing.length;
    const ok = await confirm({
      title: 'Přepsat všechna data zálohou?',
      message: <>
        <p>Všechna současná data v tomto zařízení budou <b>nahrazena</b> obsahem zálohy ze dne {new Date(parsed.manifest.createdAt).toLocaleString('cs-CZ')}.</p>
        <p>Doporučujeme nejprve vytvořit zálohu současného stavu.</p>
        {syncOn && <p className="text-ios-orange">Synchronizace je zapnutá: obnovená data se přenesou i do RODINY a ostatních připojených zařízení.</p>}
        {bad > 0 && <p className="text-ios-red">Pozor: {bad} souborů neprošlo kontrolou integrity.</p>}
      </>,
      confirmLabel: 'Obnovit zálohu', danger: true, requireText: 'OBNOVIT',
    });
    if (!ok) return;
    try {
      setProgress('Obnovuji data…');
      await restoreBackup(parsed);
      toast('Záloha obnovena');
      setTimeout(() => location.reload(), 600);
    } catch (e) { toast(`Obnova selhala, data nebyla změněna: ${(e as Error).message}`, 'error'); } finally { setProgress(null); }
  };

  const closeImport = () => { setImportFile(null); setImportManifest(null); setParsed(null); setImportErr(''); };

  return (
    <Page className="max-w-3xl">
      <PageHeader title="Nastavení a zálohy" />

      <Section title="Synchronizace přes RODINU">
        <SyncSettings />
      </Section>

      <Section title="Zálohování">
        <div className="card-pad space-y-3">
          <div className="flex items-start gap-3">
            <HardDrive size={20} className="text-ios-blue mt-0.5 shrink-0" />
            <div className="text-[14px] text-ios-label/80">
              {syncOn
                ? <>Data a přílohy jsou uložena v tomto zařízení a synchronizují se přes RODINU. Ruční záloha se přesto hodí. </>
                : <>Všechna data a přílohy jsou uložena <b>pouze v tomto zařízení</b> (IndexedDB). </>}
              Zálohu ukládejte ručně – na iPhonu/iPadu přes <i>Sdílet → Uložit do Souborů → iCloud Drive</i>, na počítači do libovolné složky (např. iCloud Drive).
              <div className="text-ios-gray mt-1">Nejde o automatickou synchronizaci s iCloudem – webová aplikace nemá přístup ke CloudKit.</div>
            </div>
          </div>
          <div className="text-[14px]">Poslední záloha: <b>{lastBackup ? new Date(lastBackup).toLocaleString('cs-CZ') : 'zatím nikdy'}</b></div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => { setResult(null); setPw(''); setPw2(''); setExportOpen(true); }}><Download size={17} /> Vytvořit zálohu</button>
            <button className="btn-secondary" onClick={() => fileRef.current?.click()}><Upload size={17} /> Obnovit ze zálohy</button>
            <button className="btn-secondary" onClick={async () => {
              setProgress('Připravuji soubory…');
              try { const b = await exportMedia((m) => setProgress(m)); await saveFile(b, `domacnost-fotografie-a-dokumenty-${new Date().toISOString().slice(0, 10)}.zip`); }
              catch (e) { toast((e as Error).message, 'error'); } finally { setProgress(null); }
            }}><Images size={17} /> Export fotografií a dokumentů</button>
            <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => onPickImport(e.target.files?.[0])} />
          </div>
        </div>
      </Section>

      <Section title="Úložiště zařízení">
        <List>
          {storage?.supported ? (
            <>
              <div className="px-4 py-3">
                <div className="flex justify-between text-[14px]"><span>Využito {fmtBytes(storage.usage)}</span><span className="text-ios-gray">z {fmtBytes(storage.quota)}</span></div>
                <div className="h-2 rounded-full bg-ios-gray6 mt-2 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(1, storage.ratio * 100)}%`, background: storage.ratio > 0.8 ? '#ff3b30' : '#007aff' }} /></div>
              </div>
              <KeyVal label="Trvalé úložiště" value={storage.persisted ? <span className="text-ios-green inline-flex items-center gap-1"><ShieldCheck size={15} /> Povoleno</span> : (
                <button className="text-ios-blue" onClick={async () => { const ok = await requestPersistence(); toast(ok ? 'Trvalé úložiště povoleno' : 'Prohlížeč žádost odmítl – nainstalujte aplikaci na plochu', ok ? 'ok' : 'info'); refreshStorage(); }}>Požádat o povolení</button>
              )} />
            </>
          ) : <KeyVal label="Informace o úložišti" value="Prohlížeč je neposkytuje" />}
        </List>
        <p className="text-[12px] text-ios-gray px-4 mt-1.5">Safari může data webu odstranit, pokud aplikaci dlouho nepoužíváte a není přidaná na plochu. Přidejte ji proto na plochu a pravidelně zálohujte.</p>
      </Section>

      <Section title="Kontrola integrity databáze">
        <div className="card-pad space-y-3">
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={async () => setIssues(await checkIntegrity())}><CheckCircle2 size={17} /> Zkontrolovat</button>
            {issues && issues.length > 0 && <button className="btn-primary" onClick={async () => {
              if (await confirm({ title: 'Opravit nalezené problémy?', message: 'Odstraní se neplatné vazby a nepoužívané soubory. Žádné položky, úkoly ani historie se nesmažou. Dokumenty bez souboru se přesunou do archivu.', confirmLabel: 'Opravit' })) {
                await repairIntegrity(); setIssues(await checkIntegrity()); toast('Opraveno');
              }
            }}>Opravit</button>}
          </div>
          {issues && (issues.length === 0
            ? <div className="text-[14px] text-ios-green inline-flex items-center gap-1.5"><CheckCircle2 size={16} /> Databáze je v pořádku.</div>
            : <ul className="text-[14px] space-y-1">{issues.map((i) => <li key={i.kind} className="flex gap-2"><AlertTriangle size={15} className="text-ios-orange mt-0.5" />{i.message}: <b>{i.count}</b></li>)}</ul>)}
        </div>
      </Section>

      <Section title="Import z aplikace RODINA">
        <div className="card-pad space-y-3">
          <p className="text-[14px] text-ios-label/80">Převezme inventář, místnosti, údržbu, servisní záznamy, dodavatele a fotografie. V RODINĚ otevřete <b>Inventář</b>, klepněte na ikonu <b>Export pro DOMÁCNOST</b>, soubor uložte a zde jej vyberte. Vše probíhá jen v tomto zařízení.</p>
          <RodinaImport />
        </div>
      </Section>

      <Section title="Struktura domu">
        <div className="card-pad flex items-center gap-3">
          <Wand2 size={20} className="text-ios-blue shrink-0" />
          <div className="flex-1 text-[14px]">Doplnit výchozí zařízení a plán údržby (existující záznamy se stejným názvem se přeskočí).</div>
          <button className="btn-secondary" onClick={async () => { const r = await seedHouseDevices(); toast(`Přidáno ${r.items} položek a ${r.tasks} úkolů`); }}>Doplnit</button>
        </div>
      </Section>

      <Section title="O aplikaci">
        <List>
          <KeyVal label="Aplikace" value="DOMÁCNOST" />
          <KeyVal label="Verze" value={APP_VERSION} />
          <KeyVal label="Verze schématu databáze" value={SCHEMA_VERSION} />
          <KeyVal label="Databáze" value={<span className="font-mono text-[13px]">{DB_NAME}</span>} />
          <KeyVal label="Ukládání" value="Lokálně v zařízení (IndexedDB), offline" />
        </List>
        <div className="flex gap-2 items-start text-[12px] text-ios-gray px-4 mt-2"><Info size={14} className="mt-0.5 shrink-0" /> Samostatná aplikace s vlastní databází – nesdílí data s aplikací RODINA. Bez zapnuté synchronizace se žádná data neodesílají na server.</div>
      </Section>

      <Section title="Smazání dat">
        <div className="card-pad">
          <button className="btn-danger" onClick={async () => {
            if (await confirm({ title: 'Smazat všechna data v zařízení?', message: 'Nevratně se odstraní celý inventář, historie, dokumenty a fotografie v tomto zařízení. Před smazáním si vytvořte zálohu. Synchronizace se odpojí – data v RODINĚ a v ostatních zařízeních zůstanou.', danger: true, confirmLabel: 'Smazat vše', requireText: 'SMAZAT VŠE' })) {
              await engine.unpair(); await db.delete(); location.reload();
            }
          }}>Smazat všechna data</button>
        </div>
      </Section>

      {/* Export */}
      <Sheet open={exportOpen} onClose={() => setExportOpen(false)} title="Vytvořit zálohu"
        footer={result ? <>
          <button className="btn-secondary" onClick={async () => { if (!(await shareFile(result.blob, result.filename))) toast('Sdílení není v tomto prohlížeči podporováno – použijte Uložit', 'info'); }}><Share size={16} /> Sdílet</button>
          <button className="btn-primary" onClick={async () => { const r = await saveFile(result.blob, result.filename); if (r !== 'cancelled') { toast('Záloha uložena'); setExportOpen(false); } }}><Download size={16} /> Uložit</button>
        </> : <><button className="btn-secondary" onClick={() => setExportOpen(false)}>Zrušit</button><button className="btn-primary" disabled={!!progress} onClick={doExport}>{progress ?? 'Vytvořit'}</button></>}>
        {result ? (
          <div className="space-y-3 text-[14px]">
            <div className="flex items-center gap-2 text-ios-green font-medium"><CheckCircle2 size={18} /> Záloha je připravena</div>
            <List>
              <KeyVal label="Soubor" value={<span className="text-[13px] break-all">{result.filename}</span>} />
              <KeyVal label="Velikost" value={fmtBytes(result.blob.size)} />
              <KeyVal label="Šifrování" value={result.manifest.encrypted ? 'AES-GCM 256, heslo' : 'Ne'} />
              <KeyVal label="Položek / příloh" value={`${result.manifest.counts.items ?? 0} / ${result.manifest.fileCount}`} />
            </List>
            <p className="text-ios-gray">Na iPhonu zvolte <b>Sdílet → Uložit do Souborů → iCloud Drive</b>.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[14px] text-ios-label/80">Záloha obsahuje celou databázi, všechny fotografie a dokumenty, manifest (datum, verze aplikace a schématu, počty záznamů) a kontrolní součty SHA-256.</p>
            <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" className="w-5 h-5 accent-ios-blue" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} /><Lock size={16} /> Šifrovat heslem</label>
            {encrypt && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Heslo (min. 8 znaků)"><TextInput type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
                <Field label="Heslo znovu"><TextInput type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></Field>
                <p className="col-span-2 text-[12px] text-ios-red">Bez hesla zálohu nelze obnovit. Heslo nikde neukládáme.</p>
              </div>
            )}
          </div>
        )}
      </Sheet>

      {/* Import */}
      <Sheet open={!!importFile} onClose={closeImport} title="Obnova ze zálohy"
        footer={<><button className="btn-secondary" onClick={closeImport}>Zrušit</button>
          {parsed ? <button className="btn bg-ios-red text-white" disabled={!!progress} onClick={doRestore}>Obnovit…</button>
            : importManifest?.encrypted && <button className="btn-primary" disabled={!importPw || !!progress} onClick={() => importFile && verify(importFile, importPw)}>{progress ?? 'Odemknout'}</button>}
        </>}>
        {importManifest && (
          <div className="space-y-3 text-[14px]">
            <List>
              <KeyVal label="Vytvořeno" value={new Date(importManifest.createdAt).toLocaleString('cs-CZ')} />
              <KeyVal label="Verze aplikace" value={importManifest.appVersion} />
              <KeyVal label="Schéma databáze" value={`v${importManifest.schemaVersion} (aplikace v${SCHEMA_VERSION})`} />
              <KeyVal label="Šifrováno" value={importManifest.encrypted ? 'Ano' : 'Ne'} />
              <KeyVal label="Velikost příloh" value={fmtBytes(importManifest.totalBytes)} />
            </List>
            {importManifest.encrypted && !parsed && (
              <Field label="Heslo zálohy"><TextInput type="password" value={importPw} onChange={(e) => setImportPw(e.target.value)} autoFocus onKeyDown={(e) => e.key === 'Enter' && importFile && verify(importFile, importPw)} /></Field>
            )}
            {progress && <div className="text-ios-gray">{progress}</div>}
            {importErr && <div className="text-ios-red">{importErr}</div>}
            {parsed && (
              <>
                <div className={parsed.integrity.failed.length || parsed.integrity.missing.length ? 'text-ios-red' : 'text-ios-green'}>
                  {parsed.integrity.failed.length || parsed.integrity.missing.length
                    ? `Kontrola integrity: ${parsed.integrity.failed.length} poškozených, ${parsed.integrity.missing.length} chybějících souborů.`
                    : `Kontrola integrity v pořádku (${parsed.integrity.checked} souborů ověřeno SHA-256).`}
                </div>
                <List>{Object.entries(importManifest.counts).filter(([k]) => TABLE_LABELS[k]).map(([k, v]) => <KeyVal key={k} label={TABLE_LABELS[k]} value={v} />)}</List>
                <p className="text-ios-gray">Datum zálohy: {fmtDate(importManifest.createdAt.slice(0, 10))}. Obnova nahradí všechna současná data.</p>
              </>
            )}
          </div>
        )}
      </Sheet>
    </Page>
  );
}
