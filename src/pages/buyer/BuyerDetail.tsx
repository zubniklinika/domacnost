import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronsDownUp, ChevronsUpDown, FileSpreadsheet, Loader2, Pencil, Printer, RefreshCw, Share, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Field, KeyVal, List, MoneyInput, Page, PageHeader, Segmented, Sheet, Stat, TextArea, TextInput, useUI } from '../../components/ui';
import { GroupCard } from '../../components/GroupCard';
import { printPdf, renderToPdf, safeFilename, sharePdf } from '../../lib/pdf';
import { BuyerReport } from './BuyerReport';
import { db } from '../../db/db';
import type { BuyerList } from '../../db/types';
import { downloadBlob } from '../../lib/files';
import { fmtDate, fmtMoney, nowIso } from '../../lib/format';
import { CONDITION_LABELS } from '../../lib/labels';
import { buyerCsv, groupLines, lineTotals, refreshBuyerList, removeBuyerLine } from '../../lib/buyer';
import { logActivity } from '../../lib/repo';

export default function BuyerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { confirm, toast } = useUI();
  const list = useLiveQuery(async () => (id ? (await db.buyerLists.get(id)) ?? null : null), [id]);
  const [by, setBy] = useState<'room' | 'category'>('room');
  const [edit, setEdit] = useState<BuyerList | null>(null);
  const [removing, setRemoving] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'print' | 'share' | null>(null);

  if (list === undefined) return <Page><div /></Page>;
  if (list === null) return <Page><PageHeader back="/kupci" title="Soupis nenalezen" /></Page>;

  const t = lineTotals(list.lines);
  const groups = groupLines(list.lines, by);
  const sc = list.scope;

  const refresh = async () => {
    if (!(await confirm({ title: 'Aktualizovat podle inventáře?', message: 'Položky a ceny se načtou znovu z aktuálního inventáře. Celé místnosti a kategorie zahrnou i nově přidané věci; archivované (např. prodané) položky ze soupisu vypadnou. Ručně odebrané položky se nevrátí.', confirmLabel: 'Aktualizovat' }))) return;
    await refreshBuyerList(list.id);
    toast('Soupis aktualizován');
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Smazat soupis?', message: `Soupis „${list.name}“ se smaže. Položky v inventáři zůstanou beze změny.`, confirmLabel: 'Smazat', danger: true }))) return;
    await db.buyerLists.delete(list.id);
    await logActivity('buyer', `Smazán soupis pro kupce „${list.name}“`);
    nav('/kupci');
  };
  const pdf = async (kind: 'print' | 'share') => {
    setBusy(kind);
    try {
      const blob = await renderToPdf(<BuyerReport list={list} by={by} />);
      const name = `${safeFilename(list.name)}-${list.snapshotAt.slice(0, 10)}.pdf`;
      const r = kind === 'print' ? await printPdf(blob, name, list.name) : await sharePdf(blob, name, list.name);
      if (r === 'downloaded') toast('PDF uloženo do Stažených souborů');
    } catch (e) {
      toast(`PDF se nepodařilo vytvořit: ${(e as Error).message}`, 'error');
    } finally { setBusy(null); }
  };
  const allOpen = groups.every((g) => open.has(g.key));

  const saveEdit = async () => {
    if (!edit) return;
    await db.buyerLists.update(list.id, { name: edit.name.trim() || list.name, buyer: edit.buyer?.trim() || undefined, askingPrice: edit.askingPrice ?? null, note: edit.note?.trim() || undefined, updatedAt: nowIso() });
    setEdit(null);
    toast('Uloženo');
  };

  return (
    <Page>
      <PageHeader back="/kupci" title={list.name}
        subtitle={`Stav k ${fmtDate(list.snapshotAt.slice(0, 10))}${list.buyer ? ` · ${list.buyer}` : ''}`}
        actions={<>
          <button className="btn-icon" title="Upravit" aria-label="Upravit" onClick={() => setEdit({ ...list })}><Pencil size={19} /></button>
          <button className="btn-icon" title="Tisk" aria-label="Tisk" disabled={!!busy} onClick={() => pdf('print')}>{busy === 'print' ? <Loader2 size={19} className="animate-spin" /> : <Printer size={19} />}</button>
          <button className="btn-icon" title="Poslat e-mailem / sdílet PDF" aria-label="Poslat e-mailem nebo sdílet PDF" disabled={!!busy} onClick={() => pdf('share')}>{busy === 'share' ? <Loader2 size={19} className="animate-spin" /> : <Share size={19} />}</button>
        </>} />

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-3">
        <div className="min-w-0 col-span-2 md:col-span-1"><Stat label="Cena pro kupce" value={list.askingPrice != null ? fmtMoney(list.askingPrice) : <span className="text-ios-gray3 text-[17px]">nezadána</span>} color="#248a3d"
          onClick={() => setEdit({ ...list })} hint={list.askingPrice == null ? 'klepnutím zadáte' : t.market ? `${Math.round((list.askingPrice / t.market) * 100)} % aktuální hodnoty` : undefined} /></div>
        <div className="min-w-0"><Stat label="Aktuální hodnota" value={fmtMoney(t.market)} hint={t.missingMarket ? `${t.missingMarket} bez ocenění` : undefined} /></div>
        <div className="min-w-0"><Stat label="Pořizovací cena" value={fmtMoney(t.purchase)} hint={`${t.count} položek`} /></div>
      </div>

      {(list.note || sc.roomIds.length > 0 || sc.categoryIds.length > 0) && (
        <List className="mt-4">
          {list.note && <KeyVal label="Poznámka" value={<span className="whitespace-pre-wrap">{list.note}</span>} />}
          {(sc.roomIds.length > 0 || sc.categoryIds.length > 0) && <ScopeInfo roomIds={sc.roomIds} categoryIds={sc.categoryIds} />}
        </List>
      )}

      <div className="flex flex-wrap items-center gap-2 mt-5 no-print">
        <Segmented value={by} onChange={setBy} options={[{ value: 'room', label: 'Podle místností' }, { value: 'category', label: 'Podle kategorií' }]} />
        <button className="btn-plain h-8 px-2 text-[13px]" onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.key)))}>
          {allOpen ? <><ChevronsDownUp size={15} /> Sbalit vše</> : <><ChevronsUpDown size={15} /> Rozbalit vše</>}
        </button>
        <div className="ml-auto flex gap-1">
          <button className={removing ? 'btn-primary h-8 text-[13px]' : 'btn-secondary h-8 text-[13px]'} onClick={() => setRemoving(!removing)}>{removing ? 'Hotovo' : 'Odebrat'}</button>
          <button className="btn-secondary h-8 text-[13px]" onClick={refresh}><RefreshCw size={14} /> Aktualizovat</button>
        </div>
      </div>

      {groups.map((g) => (
        <GroupCard key={g.key} title={g.key} count={g.totals.count} value={fmtMoney(g.totals.market)}
          sub={g.totals.purchase ? `pořízeno ${fmtMoney(g.totals.purchase)}` : undefined}
          open={open.has(g.key) || removing} onToggle={() => setOpen((o) => { const n = new Set(o); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}>
          {g.lines.map((l) => (
            <div key={l.itemId} className="row">
              <div className="flex-1 min-w-0">
                <button className="text-[15px] truncate block max-w-full text-left" onClick={() => !removing && nav(`/inventar/${l.itemId}`)}>{l.name}</button>
                <div className="text-[12px] text-ios-gray truncate">
                  {[[l.brand, l.model].filter(Boolean).join(' '), by === 'room' ? l.category : l.room, l.condition && CONDITION_LABELS[l.condition], l.purchaseDate && `pořízeno ${fmtDate(l.purchaseDate)}`, l.warrantyTo && `záruka do ${fmtDate(l.warrantyTo)}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[14px]">{l.marketValue != null ? fmtMoney(l.marketValue) : <span className="text-ios-gray3">—</span>}</div>
                {l.purchasePrice != null && <div className="text-[11px] text-ios-gray">pořízeno {fmtMoney(l.purchasePrice)}</div>}
              </div>
              {removing && (
                <button className="btn-icon text-ios-red shrink-0" aria-label={`Odebrat ${l.name}`} onClick={async () => { await removeBuyerLine(list.id, l.itemId); toast(`„${l.name}“ odebráno ze soupisu`); }}><X size={18} /></button>
              )}
            </div>
          ))}
        </GroupCard>
      ))}

      <div className="mt-4 flex justify-center">
        <button className="btn-plain text-[14px]" onClick={() => downloadBlob(buyerCsv(list), `${safeFilename(list.name)}.csv`)}><FileSpreadsheet size={16} /> Tabulka CSV (Excel, Numbers)</button>
      </div>

      <div className="mt-4 mb-4 flex justify-center">
        <button className="btn-plain text-ios-red" onClick={remove}><Trash2 size={16} /> Smazat soupis</button>
      </div>
      <p className="text-[12px] text-ios-gray text-center mb-6">Ceny jsou převzaté z inventáře ke dni {fmtDate(list.snapshotAt.slice(0, 10))}. Aktuální hodnota je odhad, nejde o znalecký posudek.</p>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Upravit soupis"
        footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Zrušit</button><button className="btn-primary" onClick={saveEdit}>Uložit</button></>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Název"><TextInput value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Kupující"><TextInput value={edit.buyer ?? ''} onChange={(e) => setEdit({ ...edit, buyer: e.target.value })} /></Field>
            <Field label="Cena pro kupce" hint={`Aktuální hodnota ${fmtMoney(t.market)} · pořizovací ${fmtMoney(t.purchase)}`}>
              <MoneyInput value={edit.askingPrice} onChange={(v) => setEdit({ ...edit, askingPrice: v })} />
            </Field>
            {t.market > 0 && (
              <div className="flex flex-wrap gap-2">
                {[100, 80, 60, 50].map((p) => (
                  <button key={p} className="btn-secondary h-8 text-[13px]" onClick={() => setEdit({ ...edit, askingPrice: Math.round((t.market * p) / 100 / 100) * 100 })}>{p} % hodnoty</button>
                ))}
              </div>
            )}
            <Field label="Poznámka"><TextArea rows={3} value={edit.note ?? ''} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
          </div>
        )}
      </Sheet>
    </Page>
  );
}

function ScopeInfo({ roomIds, categoryIds }: { roomIds: string[]; categoryIds: string[] }) {
  const names = useLiveQuery(async () => ({
    rooms: (await db.rooms.bulkGet(roomIds)).map((r) => r?.name).filter(Boolean),
    cats: (await db.categories.bulkGet(categoryIds)).map((c) => c?.name).filter(Boolean),
  }), [roomIds.join(), categoryIds.join()]);
  return <>
    {!!names?.rooms.length && <KeyVal label="Celé místnosti" value={names.rooms.join(', ')} />}
    {!!names?.cats.length && <KeyVal label="Celé kategorie" value={names.cats.join(', ')} />}
  </>;
}
