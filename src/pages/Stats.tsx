import { useLiveQuery } from 'dexie-react-hooks';
import { Download, Printer, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, ChartTooltipBox, HBarChart } from '../components/Charts';
import { Empty, List, Page, PageHeader, Row, Section, Segmented, Select, Stat } from '../components/ui';
import { db } from '../db/db';
import type { ValuationType } from '../db/types';
import { downloadBlob } from '../lib/files';
import { elementToPdf, isAppleTouch, printPdf } from '../lib/pdf';
import { fmtDate, fmtMoney, fmtMoneyCompact, sum, today } from '../lib/format';
import { roomPath, useCategories, useItems, useMap, useRooms } from '../lib/hooks';
import { totals } from '../lib/inventory';
import { CONDITION_LABELS, SERVICE_TYPE_COLORS, SERVICE_TYPE_LABELS, VALUATION_LABELS } from '../lib/labels';
import { collectCosts, groupSum, monthKey, monthRange, toCsv, topCategoryName, valueTimeline } from '../lib/stats';
import { VALUE_COLORS } from './inventory/ValuationSection';

type Tab = 'value' | 'costs' | 'history';
type Hist = 'maintenance' | 'repairs' | 'service' | 'valuations';

const MAINT_COLOR = '#007aff', SERVICE_COLOR = '#ff9500';
const monthLabel = (m: string) => { const [y, mo] = m.split('-'); return `${Number(mo)}/${y.slice(2)}`; };

export default function Stats() {
  const nav = useNavigate();
  const items = useItems() ?? [];
  const allItems = useItems(true) ?? [];
  const itemMap = useMap(allItems);
  const rooms = useRooms() ?? []; const roomMap = useMap(rooms);
  const cats = useCategories(true) ?? []; const catMap = useMap(cats);
  const vals = useLiveQuery(() => db.valuations.toArray()) ?? [];
  const logs = useLiveQuery(() => db.taskLogs.toArray()) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray()) ?? [];
  const taskMap = useMap(tasks);
  const services = useLiveQuery(() => db.services.filter((s) => !s.archived).toArray()) ?? [];
  const contacts = useMap(useLiveQuery(() => db.contacts.toArray()));
  const [tab, setTab] = useState<Tab>('value');
  const [hist, setHist] = useState<Hist>('maintenance');
  const [year, setYear] = useState<string>('all');
  const [tables, setTables] = useState(false);

  const t = totals(items);
  const timeline = useMemo(() => valueTimeline(vals, new Set(items.map((i) => i.id))), [vals, items]);

  const byRoom = useMemo(() => {
    const m = groupSum(items, (i) => i.roomId, (i) => i.marketValue ?? 0);
    return [...m.entries()].filter(([, v]) => v > 0).map(([k, v]) => ({ id: k, name: k === '_none' ? 'Bez místnosti' : roomPath(k, roomMap) || '?', value: v })).sort((a, b) => b.value - a.value);
  }, [items, roomMap]);
  const byCat = useMemo(() => {
    const m = groupSum(items, (i) => i.categoryId, (i) => i.marketValue ?? 0);
    return [...m.entries()].filter(([, v]) => v > 0).map(([k, v]) => ({ id: k, name: topCategoryName(k, catMap), value: v })).sort((a, b) => b.value - a.value);
  }, [items, catMap]);

  const allCosts = useMemo(() => collectCosts(logs, taskMap, services, itemMap), [logs, taskMap, services, itemMap]);
  const years = [...new Set(allCosts.map((c) => c.date.slice(0, 4)))].sort().reverse();
  const costs = year === 'all' ? allCosts : allCosts.filter((c) => c.date.startsWith(year));
  const costMaint = sum(costs.filter((c) => c.source === 'maintenance').map((c) => c.amount));
  const costSvc = sum(costs.filter((c) => c.source !== 'maintenance').map((c) => c.amount));

  const costPeriods = useMemo(() => {
    if (!costs.length) return [];
    if (year === 'all') {
      const ys = [...new Set(costs.map((c) => c.date.slice(0, 4)))].sort();
      return ys.map((y) => ({ period: y, maintenance: sum(costs.filter((c) => c.date.startsWith(y) && c.source === 'maintenance').map((c) => c.amount)), service: sum(costs.filter((c) => c.date.startsWith(y) && c.source !== 'maintenance').map((c) => c.amount)) }));
    }
    return monthRange(`${year}-01`, `${year}-12`).map((m) => ({ period: monthLabel(m), maintenance: sum(costs.filter((c) => monthKey(c.date) === m && c.source === 'maintenance').map((c) => c.amount)), service: sum(costs.filter((c) => monthKey(c.date) === m && c.source !== 'maintenance').map((c) => c.amount)) }));
  }, [costs, year]);
  const costByCat = [...groupSum(costs, (c) => (c.categoryId ? (catMap.get(c.categoryId)?.parentId ?? c.categoryId) : null), (c) => c.amount).entries()].map(([k, v]) => ({ id: k, name: topCategoryName(k, catMap), value: v })).sort((a, b) => b.value - a.value);
  const costByItem = [...groupSum(costs.filter((c) => c.itemId), (c) => c.itemId, (c) => c.amount).entries()].map(([k, v]) => ({ id: k, name: itemMap.get(k)?.name ?? '?', value: v })).sort((a, b) => b.value - a.value).slice(0, 12);

  // ─── Exporty ───
  const stamp = today();
  const exportInventory = () => downloadBlob(toCsv([
    ['Název', 'Značka', 'Model', 'Výrobní číslo', 'Sériové číslo', 'Kategorie', 'Místnost', 'Umístění', 'Datum pořízení', 'Dodavatel', 'Pořizovací cena', 'Tržní hodnota', 'Datum ocenění', 'Záruka do', 'Stav', 'Poznámka'],
    ...items.map((i) => [i.name, i.brand, i.model, i.manufacturerNumber, i.serialNumber, topCategoryName(i.categoryId, catMap), roomPath(i.roomId, roomMap), i.location, i.purchaseDate, i.supplier, i.purchasePrice, i.marketValue, i.lastValuationDate, i.warrantyTo, i.condition ? CONDITION_LABELS[i.condition] : '', i.note]),
  ]), `domacnost-inventar-${stamp}.csv`);
  const exportCosts = () => downloadBlob(toCsv([
    ['Datum', 'Zdroj', 'Zařízení', 'Kategorie', 'Popis', 'Částka'],
    ...costs.map((c) => [c.date, c.source === 'maintenance' ? 'Údržba' : SERVICE_TYPE_LABELS[c.source], c.itemId ? itemMap.get(c.itemId)?.name : '', topCategoryName(c.categoryId, catMap), c.label, c.amount]),
  ]), `domacnost-naklady-${year}-${stamp}.csv`);
  const exportValueTimeline = () => downloadBlob(toCsv([['Měsíc', 'Pořizovací', 'Tržní'], ...timeline.map((p) => [p.month, p.purchase, p.market])]), `domacnost-vyvoj-hodnoty-${stamp}.csv`);
  const exportHistory = () => {
    if (hist === 'maintenance') return downloadBlob(toCsv([['Datum', 'Úkol', 'Činnost', 'Zařízení', 'Osoba', 'Náklady', 'Poznámka'], ...logs.sort((a, b) => b.date.localeCompare(a.date)).map((l) => { const tk = taskMap.get(l.taskId); return [l.date, tk?.title, l.activity, tk?.itemId ? itemMap.get(tk.itemId)?.name : tk?.area, l.person, l.cost, l.note]; })]), `domacnost-historie-udrzby-${stamp}.csv`);
    if (hist === 'valuations') return downloadBlob(toCsv([['Datum', 'Položka', 'Typ ocenění', 'Hodnota', 'Poznámka'], ...vals.sort((a, b) => b.date.localeCompare(a.date)).map((v) => [v.date, itemMap.get(v.itemId)?.name, VALUATION_LABELS[v.type], v.value, v.note])]), `domacnost-historie-oceneni-${stamp}.csv`);
    const list = services.filter((s) => hist === 'service' || s.type === 'repair').sort((a, b) => b.date.localeCompare(a.date));
    return downloadBlob(toCsv([['Datum', 'Typ', 'Zařízení', 'Firma', 'Technik', 'Závada', 'Oprava', 'Náklady', 'Záruka do', 'Další servis'], ...list.map((s) => [s.date, SERVICE_TYPE_LABELS[s.type], s.itemId ? itemMap.get(s.itemId)?.name : '', s.contactId ? contacts.get(s.contactId)?.name : '', s.technician, s.fault, s.repair, s.cost, s.repairWarrantyTo, s.nextServiceDate])]), `domacnost-${hist === 'repairs' ? 'opravy' : 'servis'}-${stamp}.csv`);
  };

  return (
    <Page>
      <PageHeader title="Historie a statistiky" actions={<button className="btn-icon" title="Tisk" aria-label="Tisk" onClick={async () => {
        if (!isAppleTouch()) { window.print(); return; }
        const el = document.querySelector('main') as HTMLElement | null;
        if (el) await printPdf(await elementToPdf(el), `domacnost-statistiky-${today()}.pdf`, 'Historie a statistiky');
      }}><Printer size={20} /></button>} />
      <div className="flex flex-wrap items-center gap-2 mt-2 no-print">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'value', label: 'Hodnota majetku' }, { value: 'costs', label: 'Náklady' }, { value: 'history', label: 'Historie' }]} />
        <button className={`btn-plain h-8 text-[13px] ml-auto ${tables ? 'bg-ios-blue/10' : ''}`} onClick={() => setTables(!tables)}><Table2 size={15} /> Tabulky</button>
      </div>

      {tab === 'value' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
            <Stat label="Položek" value={t.count} />
            <Stat label={VALUATION_LABELS.purchase} value={fmtMoney(t.purchase)} />
            <Stat label={VALUATION_LABELS.market} value={fmtMoney(t.market)} />
          </div>
          <Section title="Vývoj hodnoty inventáře" action={<button className="btn-plain h-8 text-[13px] no-print" onClick={exportValueTimeline}><Download size={15} /> CSV</button>}>
            <div className="card-pad">
              {timeline.length < 2 ? <div className="text-[14px] text-ios-gray py-6 text-center">Graf se zobrazí, jakmile budou ocenění alespoň ze dvou různých měsíců.</div> : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={timeline} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#eef0f3" vertical={false} />
                      <XAxis dataKey="month" tickFormatter={monthLabel} {...AXIS} minTickGap={24} />
                      <YAxis tickFormatter={(v) => fmtMoneyCompact(v)} {...AXIS} width={60} />
                      <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
                        <ChartTooltipBox title={monthLabel(String(label))} rows={payload.map((p) => ({ label: VALUATION_LABELS[p.dataKey as ValuationType], value: fmtMoney(Number(p.value)), color: String(p.color) }))} />
                      ) : null} />
                      <Legend formatter={(v) => <span className="text-[12px] text-ios-label">{VALUATION_LABELS[v as ValuationType]}</span>} iconType="plainline" />
                      {(['market', 'purchase'] as ValuationType[]).map((k) => <Line key={k} type="monotone" dataKey={k} stroke={VALUE_COLORS[k]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />)}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {tables && timeline.length > 0 && <DataTable head={['Měsíc', 'Pořizovací', 'Tržní']} rows={timeline.slice().reverse().map((p) => [monthLabel(p.month), fmtMoney(p.purchase), fmtMoney(p.market)])} />}
            </div>
          </Section>
          <div className="grid lg:grid-cols-2 gap-x-4">
            <Section title="Aktuální hodnota podle místností">
              <div className="card-pad">{byRoom.length ? <HBarChart data={byRoom} onClick={(id) => id && id !== '_none' && nav(`/mistnosti/${id}`)} /> : <NoData />}
                {tables && <DataTable head={['Místnost', 'Hodnota']} rows={byRoom.map((r) => [r.name, fmtMoney(r.value)])} />}</div>
            </Section>
            <Section title="Aktuální hodnota podle kategorií">
              <div className="card-pad">{byCat.length ? <HBarChart data={byCat} onClick={(id) => id && id !== '_none' && nav(`/inventar?kategorie=${id}`)} /> : <NoData />}
                {tables && <DataTable head={['Kategorie', 'Hodnota']} rows={byCat.map((r) => [r.name, fmtMoney(r.value)])} />}</div>
            </Section>
          </div>
          <div className="mt-4 no-print"><button className="btn-secondary" onClick={exportInventory}><Download size={16} /> Export inventáře (CSV)</button></div>
        </>
      )}

      {tab === 'costs' && (
        <>
          <div className="flex items-center gap-2 mt-4 no-print">
            <span className="text-[14px] text-ios-gray">Období</span>
            <Select value={year} onChange={setYear} className="w-auto h-8 text-[14px]">
              <option value="all">Všechny roky</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
            <button className="btn-plain h-8 text-[13px] ml-auto" onClick={exportCosts}><Download size={15} /> Export CSV</button>
          </div>
          <div className="grid grid-cols-3 gap-3 mt-3">
            <Stat label="Náklady celkem" value={fmtMoney(costMaint + costSvc)} />
            <Stat label="Údržba" value={fmtMoney(costMaint)} />
            <Stat label="Servis a opravy" value={fmtMoney(costSvc)} />
          </div>
          {costs.length === 0 ? <div className="mt-4"><Empty title="Zatím žádné náklady" text="Náklady se počítají ze záznamů provedené údržby a servisních zásahů." /></div> : (
            <>
              <Section title={year === 'all' ? 'Náklady podle let' : `Náklady podle měsíců ${year}`}>
                <div className="card-pad h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={costPeriods} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#eef0f3" vertical={false} />
                      <XAxis dataKey="period" {...AXIS} />
                      <YAxis tickFormatter={(v) => fmtMoneyCompact(v)} {...AXIS} width={60} />
                      <Tooltip cursor={{ fill: '#f2f2f7' }} content={({ active, payload, label }) => active && payload?.length ? (
                        <ChartTooltipBox title={String(label)} rows={[...payload.map((p) => ({ label: p.dataKey === 'maintenance' ? 'Údržba' : 'Servis a opravy', value: fmtMoney(Number(p.value)), color: String(p.color) })), { label: 'Celkem', value: fmtMoney(sum(payload.map((p) => Number(p.value)))) }]} />
                      ) : null} />
                      <Legend formatter={(v) => <span className="text-[12px] text-ios-label">{v === 'maintenance' ? 'Údržba' : 'Servis a opravy'}</span>} iconType="circle" iconSize={8} />
                      <Bar dataKey="maintenance" stackId="a" fill={MAINT_COLOR} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                      <Bar dataKey="service" stackId="a" fill={SERVICE_COLOR} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {tables && <div className="card-pad mt-2"><DataTable head={['Období', 'Údržba', 'Servis', 'Celkem']} rows={costPeriods.map((p) => [p.period, fmtMoney(p.maintenance), fmtMoney(p.service), fmtMoney(p.maintenance + p.service)])} /></div>}
              </Section>
              <div className="grid lg:grid-cols-2 gap-x-4">
                <Section title="Náklady podle kategorií"><div className="card-pad"><HBarChart data={costByCat} />{tables && <DataTable head={['Kategorie', 'Náklady']} rows={costByCat.map((r) => [r.name, fmtMoney(r.value)])} />}</div></Section>
                <Section title="Náklady podle zařízení"><div className="card-pad">{costByItem.length ? <HBarChart data={costByItem} onClick={(id) => id && nav(`/inventar/${id}`)} /> : <NoData />}{tables && <DataTable head={['Zařízení', 'Náklady']} rows={costByItem.map((r) => [r.name, fmtMoney(r.value)])} />}</div></Section>
              </div>
              <Section title="Historie nákladů">
                <List>{costs.slice(0, 100).map((c, i) => (
                  <Row key={i} title={c.label} subtitle={[fmtDate(c.date), c.source === 'maintenance' ? 'Údržba' : SERVICE_TYPE_LABELS[c.source], c.itemId && itemMap.get(c.itemId)?.name].filter(Boolean).join(' · ')} right={fmtMoney(c.amount)}
                    onClick={() => nav(c.source === 'maintenance' ? `/udrzba/${c.refId}` : `/servis/${c.refId}`)} />
                ))}</List>
              </Section>
            </>
          )}
        </>
      )}

      {tab === 'history' && (
        <>
          <div className="flex flex-wrap items-center gap-2 mt-4 no-print">
            <Segmented value={hist} onChange={setHist} options={[{ value: 'maintenance', label: 'Údržba' }, { value: 'repairs', label: 'Opravy' }, { value: 'service', label: 'Servis' }, { value: 'valuations', label: 'Ocenění' }]} />
            <button className="btn-plain h-8 text-[13px] ml-auto" onClick={exportHistory}><Download size={15} /> Export CSV</button>
          </div>
          <Section>
            {hist === 'maintenance' && (logs.length === 0 ? <Empty title="Žádná historie údržby" /> : (
              <List>{logs.slice().sort((a, b) => b.date.localeCompare(a.date)).map((l) => { const tk = taskMap.get(l.taskId); return (
                <Row key={l.id} title={l.activity} subtitle={[fmtDate(l.date), tk?.itemId ? itemMap.get(tk.itemId)?.name : tk?.area, l.person].filter(Boolean).join(' · ')} right={l.cost != null ? fmtMoney(l.cost) : ''} onClick={() => tk && nav(`/udrzba/${tk.id}`)} />
              ); })}</List>
            ))}
            {(hist === 'repairs' || hist === 'service') && (() => {
              const list = services.filter((s) => hist === 'service' || s.type === 'repair').sort((a, b) => b.date.localeCompare(a.date));
              return list.length === 0 ? <Empty title="Žádné záznamy" /> : (
                <List>{list.map((s) => (
                  <Row key={s.id} title={s.itemId ? itemMap.get(s.itemId)?.name ?? '—' : s.fault || 'Servis'} subtitle={[fmtDate(s.date), SERVICE_TYPE_LABELS[s.type], s.contactId && contacts.get(s.contactId)?.name].filter(Boolean).join(' · ')}
                    right={<span style={{ color: SERVICE_TYPE_COLORS[s.type] }}>{fmtMoney(s.cost)}</span>} onClick={() => nav(`/servis/${s.id}`)} />
                ))}</List>
              );
            })()}
            {hist === 'valuations' && (vals.length === 0 ? <Empty title="Žádná ocenění" /> : (
              <List>{vals.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).map((v) => (
                <Row key={v.id} title={itemMap.get(v.itemId)?.name ?? '—'} subtitle={[fmtDate(v.date), VALUATION_LABELS[v.type], v.note].filter(Boolean).join(' · ')} right={fmtMoney(v.value)} onClick={() => nav(`/inventar/${v.itemId}`)} />
              ))}</List>
            ))}
          </Section>
        </>
      )}
    </Page>
  );
}

function NoData() { return <div className="text-[14px] text-ios-gray py-6 text-center">Zatím bez dat</div>; }

function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto mt-3 border-t border-ios-sep pt-2">
      <table className="w-full text-[13px]">
        <thead><tr>{head.map((h, i) => <th key={h} className={`py-1.5 font-medium text-ios-gray ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-ios-sep/60">{r.map((c, j) => <td key={j} className={`py-1.5 ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
