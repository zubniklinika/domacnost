import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Field, MoneyInput, Section, Select, Sheet, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { Item, ValuationType } from '../../db/types';
import { fmtDate, fmtMoney, fmtMoneyCompact, today } from '../../lib/format';
import { VALUATION_HINTS, VALUATION_LABELS } from '../../lib/labels';
import { addValuation, deleteValuation } from '../../lib/repo';

export const VALUE_COLORS: Record<ValuationType, string> = { market: '#007aff', purchase: '#ff9500', replacement: '#248a3d' };
const COLORS = VALUE_COLORS;
/** Zobrazované typy ocenění (reprodukční hodnota se v aplikaci nepoužívá; starší záznamy zůstávají uložené). */
const SHOWN: ValuationType[] = ['purchase', 'market'];

export function ValuationSection({ item }: { item: Item }) {
  const vals = (useLiveQuery(() => db.valuations.where('itemId').equals(item.id).toArray(), [item.id]) ?? []).filter((v) => SHOWN.includes(v.type));
  const sorted = [...vals].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ValuationType>('market');
  const [value, setValue] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const { toast, confirm } = useUI();

  const chartData = (() => {
    const dates = [...new Set(vals.map((v) => v.date))].sort();
    const last: Partial<Record<ValuationType, number>> = {};
    return dates.map((d) => {
      for (const v of vals.filter((x) => x.date === d).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) last[v.type] = v.value;
      return { date: d, ...last };
    });
  })();

  const submit = async () => {
    if (value == null) return toast('Zadejte hodnotu', 'error');
    if (!date) return toast('Zadejte datum', 'error');
    await addValuation({ itemId: item.id, type, value, date, note: note || undefined });
    toast('Ocenění uloženo');
    setOpen(false); setValue(null); setNote('');
  };

  return (
    <Section title="Ocenění" action={<button className="btn-plain h-8 text-[14px]" onClick={() => { setDate(today()); setOpen(true); }}><Plus size={16} /> Nové ocenění</button>}>
      <div className="grid grid-cols-2 gap-2">
        {SHOWN.map((t) => {
          const v = t === 'purchase' ? item.purchasePrice : item.marketValue;
          return (
            <div key={t} className="card-pad py-3" title={VALUATION_HINTS[t]}>
              <div className="text-[11px] sm:text-[12px] text-ios-gray leading-tight">{VALUATION_LABELS[t]}</div>
              <div className="font-semibold text-[16px] sm:text-[19px] mt-1" style={{ color: v != null ? COLORS[t] : undefined }}>{fmtMoney(v)}</div>
            </div>
          );
        })}
      </div>
      <div className="text-[12px] text-ios-gray px-2 mt-1.5">Poslední ocenění: {fmtDate(item.lastValuationDate)} · Hodnoty se nikdy nesnižují automaticky.</div>

      {chartData.length > 1 && (
        <div className="card-pad mt-3 h-48">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#e5e5ea" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d) => fmtDate(d)} tick={{ fontSize: 11, fill: '#8e8e93' }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => fmtMoneyCompact(v)} tick={{ fontSize: 11, fill: '#8e8e93' }} axisLine={false} tickLine={false} width={60} />
              <Tooltip formatter={(v, n) => [fmtMoney(Number(v)), VALUATION_LABELS[n as ValuationType]]} labelFormatter={(d) => fmtDate(String(d))} />
              {SHOWN.map((t) => <Line key={t} type="stepAfter" dataKey={t} stroke={COLORS[t]} strokeWidth={2} dot={{ r: 3 }} connectNulls />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {sorted.length > 0 && (
        <div className="card mt-3 divide-ios overflow-hidden">
          <div className="px-4 py-2 text-[13px] font-medium text-ios-gray">Historie ocenění</div>
          {sorted.map((v) => (
            <div key={v.id} className="row py-2">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: COLORS[v.type] }} />
              <div className="flex-1 min-w-0">
                <div className="text-[14px]">{VALUATION_LABELS[v.type]}</div>
                <div className="text-[12px] text-ios-gray truncate">{fmtDate(v.date)}{v.note ? ` · ${v.note}` : ''}</div>
              </div>
              <div className="text-[14px] font-medium">{fmtMoney(v.value)}</div>
              <button className="btn-icon w-7 h-7 text-ios-gray" onClick={async () => {
                if (await confirm({ title: 'Smazat záznam ocenění?', message: 'Odstraní se pouze tento záznam z historie. Aktuální hodnoty v kartě položky zůstanou beze změny.', danger: true, confirmLabel: 'Smazat' })) await deleteValuation(v.id);
              }}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title="Nové ocenění"
        footer={<><button className="btn-secondary" onClick={() => setOpen(false)}>Zrušit</button><button className="btn-primary" onClick={submit}>Uložit</button></>}>
        <div className="space-y-3">
          <Field label="Typ ocenění" hint={VALUATION_HINTS[type]}>
            <Select value={type} onChange={(v) => setType(v as ValuationType)}>
              {(['market', 'purchase'] as ValuationType[]).map((t) => <option key={t} value={t}>{VALUATION_LABELS[t]}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nová hodnota"><MoneyInput value={value} onChange={setValue} /></Field>
            <Field label="Datum"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <Field label="Poznámka"><TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="Zdroj odhadu, důvod změny…" /></Field>
        </div>
      </Sheet>
    </Section>
  );
}
