import { ArrowDownToLine, CheckCircle2, Link2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Badge, Sheet, cx, useUI } from '../components/ui';
import { fmtBytes, fmtDate, fmtMoney } from '../lib/format';
import { categoryFor, importRodina, parseRodinaZip, previewRodina, type ImportPreview, type ImportResult, type ParsedRodina } from '../lib/rodina';

const CLASS_LABEL: Record<string, string> = {
  REAL_ESTATE: 'Nemovitost', BUSINESS: 'Firma', VEHICLE: 'Vozidlo', INVESTMENT: 'Investice', VALUABLES: 'Cennosti',
  ELECTRONICS: 'Elektronika', SPORTS: 'Sport', FURNITURE: 'Nábytek', APPLIANCE: 'Spotřebič', HOME_TECH: 'Technika domu',
  LIGHTING: 'Osvětlení', GARDEN: 'Zahrada', WELLNESS: 'Wellness', DECOR: 'Dekorace', OTHER: 'Ostatní',
};

/** Import inventáře a údržby ze souboru „Export pro DOMÁCNOST“ aplikace RODINA. */
export function RodinaImport() {
  const { toast } = useUI();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedRodina | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [merge, setMerge] = useState(true);
  const [tasks, setTasks] = useState(true);
  const [services, setServices] = useState(true);
  const [files, setFiles] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const pick = async (f?: File) => {
    if (!f) return;
    setBusy('Načítám export…'); setResult(null);
    try {
      const p = await parseRodinaZip(f);
      const pv = await previewRodina(p);
      setParsed(p); setPreview(pv);
      setSel(new Set(pv.assets.filter((a) => a.selectedByDefault).map((a) => a.asset.id)));
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(null); if (input.current) input.current.value = ''; }
  };

  const groups = useMemo(() => {
    const a = preview?.assets ?? [];
    return [
      { title: 'Inventář domu', list: a.filter((x) => x.asset.isInventory && !x.asset.limited) },
      { title: 'Další majetek z RODINY (odkazuje na něj údržba)', list: a.filter((x) => !x.asset.isInventory || x.asset.limited) },
    ].filter((g) => g.list.length);
  }, [preview]);

  const run = async () => {
    if (!parsed) return;
    setBusy('Importuji…');
    try {
      const r = await importRodina(parsed, { selectedAssetIds: sel, mergeByName: merge, includeTasks: tasks, includeServices: services, includeFiles: files });
      setResult(r);
      toast('Import dokončen');
    } catch (e) { toast(`Import selhal, nic se neuložilo: ${(e as Error).message}`, 'error'); } finally { setBusy(null); }
  };

  const close = () => { setParsed(null); setPreview(null); setResult(null); };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const d = parsed?.data;

  return (
    <>
      <button className="btn-secondary" disabled={!!busy} onClick={() => input.current?.click()}><ArrowDownToLine size={17} /> {busy ?? 'Import z aplikace RODINA'}</button>
      <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={(e) => pick(e.target.files?.[0])} />

      <Sheet open={!!parsed} onClose={close} title="Import z aplikace RODINA" wide
        footer={result ? <button className="btn-primary" onClick={close}>Hotovo</button> : <>
          <button className="btn-secondary" onClick={close}>Zrušit</button>
          <button className="btn-primary" disabled={!!busy} onClick={run}>{busy ?? `Importovat (${sel.size} předmětů)`}</button>
        </>}>
        {result ? (
          <div className="space-y-3 text-[15px]">
            <div className="flex items-center gap-2 text-ios-green font-semibold"><CheckCircle2 size={19} /> Import dokončen</div>
            <div className="card divide-ios">
              {([['Nové položky', result.items], ['Sloučené s existujícími', result.merged], ['Nové místnosti', result.rooms], ['Nové kategorie', result.categories], ['Úkoly údržby', result.tasks], ['Záznamy provedení', result.logs], ['Servisní záznamy', result.services], ['Servisní firmy', result.contacts], ['Fotografie a dokumenty', result.files], ['Přeskočeno (již importováno)', result.skipped]] as [string, number][]).map(([l, n]) => (
                <div key={l} className="row py-2 min-h-0"><span className="flex-1">{l}</span><b>{n}</b></div>
              ))}
            </div>
            <p className="text-[13px] text-ios-gray">Hodnoty převzaté z RODINY jsou v historii ocenění označené poznámkou. Dál se automaticky nemění. Doplňte místnosti a zkontrolujte kategorie.</p>
          </div>
        ) : preview && d && (
          <div className="space-y-4 text-[14px]">
            <div className="text-ios-gray">Export ze dne {fmtDate(d.exportedAt.slice(0, 10))} · {preview.counts.rooms} místností · {preview.counts.tasks} úkolů ({preview.counts.completions} provedení) · {preview.counts.services} servisních záznamů · {preview.counts.suppliers} dodavatelů · {preview.counts.files} souborů ({fmtBytes([...parsed!.blobs.values()].reduce((s, b) => s + b.size, 0))})</div>
            {d.includes.moneyHidden && <div className="text-ios-orange">Export neobsahuje částky – váš účet v RODINĚ má skryté citlivé údaje.</div>}
            {!d.includes.household && <div className="text-ios-orange">Export neobsahuje údržbu – v RODINĚ nemáte oprávnění k modulu Domácnost.</div>}
            {parsed!.checksumMismatch.length > 0 && <div className="text-ios-orange">{parsed!.checksumMismatch.length} souborů neodpovídá kontrolnímu součtu z RODINY.</div>}
            {preview.already > 0 && <div className="text-ios-gray">Část dat už byla dříve importována – tyto záznamy se přeskočí.</div>}

            <div className="space-y-2">
              <label className="flex items-center gap-2"><input type="checkbox" className="w-5 h-5 shrink-0 accent-ios-blue" checked={merge} onChange={(e) => setMerge(e.target.checked)} /> Spárovat se stejnojmennými položkami v DOMÁCNOSTI (doplní jen prázdné údaje)</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="w-5 h-5 shrink-0 accent-ios-blue" checked={tasks} onChange={(e) => setTasks(e.target.checked)} disabled={!d.tasks.length} /> Úkoly údržby a historie provedení</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="w-5 h-5 shrink-0 accent-ios-blue" checked={services} onChange={(e) => setServices(e.target.checked)} disabled={!d.serviceRecords.length} /> Servisní záznamy</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="w-5 h-5 shrink-0 accent-ios-blue" checked={files} onChange={(e) => setFiles(e.target.checked)} disabled={!parsed!.blobs.size} /> Fotografie a dokumenty</label>
            </div>

            {groups.map((g) => (
              <div key={g.title}>
                <div className="flex items-center justify-between mb-1.5 px-1">
                  <div className="text-[13px] uppercase tracking-wide text-ios-gray font-medium">{g.title}</div>
                  <div className="flex gap-1">
                    <button className="btn-plain h-7 text-[13px]" onClick={() => setSel((s) => new Set([...s, ...g.list.filter((x) => !x.asset.limited && !x.alreadyImported).map((x) => x.asset.id)]))}>Vše</button>
                    <button className="btn-plain h-7 text-[13px]" onClick={() => setSel((s) => { const n = new Set(s); g.list.forEach((x) => n.delete(x.asset.id)); return n; })}>Nic</button>
                  </div>
                </div>
                <div className="card divide-ios max-h-[40vh] overflow-y-auto">
                  {g.list.map(({ asset: a, matchName, alreadyImported }) => (
                    <label key={a.id} className={cx('row py-2.5', (a.limited || alreadyImported) ? 'opacity-50' : 'cursor-pointer')}>
                      <input type="checkbox" className="w-5 h-5 accent-ios-blue shrink-0" disabled={a.limited || alreadyImported} checked={sel.has(a.id)} onChange={() => toggle(a.id)} />
                      <div className="flex-1 min-w-0">
                        <div className="truncate">{a.name}</div>
                        <div className="text-[12px] text-ios-gray truncate">
                          {[CLASS_LABEL[a.assetClass] ?? a.assetClass, a.limited ? 'bez oprávnění – nelze importovat' : `→ ${categoryFor(a.name, a.assetClass, a.subcategory ?? '')}`, a.isActive === false ? 'vyřazeno' : null].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        {alreadyImported ? <Badge color="#8e8e93">importováno</Badge> : matchName && merge ? <Badge color="#5856d6"><Link2 size={11} /> sloučit</Badge> : null}
                        {a.value != null && <div className="text-[12px] text-ios-gray mt-0.5">{fmtMoney(a.manualValue ?? a.value)}</div>}
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-[12px] text-ios-gray">Import nic nemaže ani nepřepisuje. Data v RODINĚ zůstanou beze změny. Opakovaný import stejného exportu již převzaté záznamy přeskočí.</p>
          </div>
        )}
      </Sheet>
    </>
  );
}
