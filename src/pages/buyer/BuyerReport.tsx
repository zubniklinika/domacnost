import type { BuyerList } from '../../db/types';
import { fmtDate, fmtMoney } from '../../lib/format';
import { CONDITION_LABELS } from '../../lib/labels';
import { groupLines, lineTotals } from '../../lib/buyer';

/** Soupis pro kupce v grafické podobě aplikace – podklad pro PDF (tisk, e-mail). */
export function BuyerReport({ list, by }: { list: BuyerList; by: 'room' | 'category' }) {
  const t = lineTotals(list.lines);
  const groups = groupLines(list.lines, by);
  return (
    <div className="bg-ios-bg text-ios-label p-6" style={{ fontFamily: 'inherit' }}>
      <div data-pdf-break className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[12px] uppercase tracking-wide text-ios-gray font-medium">Soupis vybavení pro kupce</div>
          <h1 className="text-[28px] font-bold tracking-tight leading-tight break-words">{list.name}</h1>
          <div className="text-[14px] text-ios-gray mt-0.5">Stav k {fmtDate(list.snapshotAt.slice(0, 10))}{list.buyer ? ` · Kupující: ${list.buyer}` : ''}</div>
        </div>
        <div className="text-right text-[12px] text-ios-gray shrink-0 pt-1">DOMÁCNOST</div>
      </div>

      <div className="grid grid-cols-3 gap-3 mt-4">
        {list.askingPrice != null && (
          <div className="card-pad min-w-0"><div className="text-[12px] text-ios-gray">Cena pro kupce</div><div className="text-[22px] font-semibold tracking-tight" style={{ color: '#248a3d' }}>{fmtMoney(list.askingPrice)}</div></div>
        )}
        <div className="card-pad min-w-0"><div className="text-[12px] text-ios-gray">Aktuální hodnota</div><div className="text-[22px] font-semibold tracking-tight">{fmtMoney(t.market)}</div></div>
        <div className="card-pad min-w-0"><div className="text-[12px] text-ios-gray">Pořizovací cena</div><div className="text-[22px] font-semibold tracking-tight">{fmtMoney(t.purchase)}</div></div>
        {list.askingPrice == null && (
          <div className="card-pad min-w-0"><div className="text-[12px] text-ios-gray">Počet položek</div><div className="text-[22px] font-semibold tracking-tight">{t.count}</div></div>
        )}
      </div>
      {list.note && <div data-pdf-break className="card-pad mt-3 text-[14px] whitespace-pre-wrap break-words">{list.note}</div>}

      {groups.map((g) => (
        <div key={g.key} className="card overflow-hidden mt-4">
          <div data-pdf-break className="flex items-center gap-3 px-4 py-2.5 bg-ios-gray6">
            <div className="flex-1 min-w-0 font-semibold text-[15px] break-words">{g.key}</div>
            <div className="text-[13px] text-ios-gray shrink-0">{g.totals.count} pol.</div>
            <div className="text-[15px] font-semibold shrink-0">{fmtMoney(g.totals.market)}</div>
          </div>
          {g.lines.map((l) => (
            <div key={l.itemId} data-pdf-break className="flex items-start gap-3 px-4 py-2 border-t border-ios-sep">
              <div className="flex-1 min-w-0">
                <div className="text-[14px] break-words">{l.name}</div>
                <div className="text-[11px] text-ios-gray break-words">
                  {[[l.brand, l.model].filter(Boolean).join(' '), by === 'room' ? l.category : l.room, l.condition && CONDITION_LABELS[l.condition], l.purchaseDate && `pořízeno ${fmtDate(l.purchaseDate)}`, l.warrantyTo && `záruka do ${fmtDate(l.warrantyTo)}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[14px]">{l.marketValue != null ? fmtMoney(l.marketValue) : '—'}</div>
                {l.purchasePrice != null && <div className="text-[11px] text-ios-gray">pořízeno {fmtMoney(l.purchasePrice)}</div>}
              </div>
            </div>
          ))}
        </div>
      ))}

      <div data-pdf-break className="card-pad mt-4 flex items-center justify-between gap-4">
        <div className="font-semibold text-[15px]">Celkem {t.count} položek</div>
        <div className="text-right">
          <div className="text-[16px] font-semibold">{fmtMoney(t.market)}</div>
          <div className="text-[11px] text-ios-gray">pořizovací cena {fmtMoney(t.purchase)}</div>
        </div>
      </div>
      <p data-pdf-break className="text-[11px] text-ios-gray text-center mt-4">Ceny podle inventáře ke dni {fmtDate(list.snapshotAt.slice(0, 10))}. Aktuální hodnota je odhad, nejde o znalecký posudek.</p>
    </div>
  );
}
