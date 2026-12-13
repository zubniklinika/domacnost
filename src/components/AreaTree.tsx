import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Phone } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Contact, MaintenanceArea } from '../db/types';
import { areaTree } from '../lib/areas';
import { telHref } from './ContactCard';
import { GroupCard } from './GroupCard';
import { cx } from './ui';

type Unit = [string, string, string];
const word = (n: number, u: Unit) => u[n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2];

/**
 * Rozbalovací strom oblastí (Dům › Tepelné čerpadlo…) pro libovolné záznamy s oblastí.
 * Stav rozbalení se pamatuje v localStorage pod `storageKey`; výchozí je sbaleno.
 */
export function AreaTree<T extends { id: string }>({ entries, areaOf, areas, contacts, renderRow, summary, sub, unit, storageKey, expandAll, noneLabel = 'Bez oblasti' }: {
  entries: T[]; areaOf: (e: T) => string | null | undefined; areas: MaintenanceArea[]; contacts?: Map<string, Contact>;
  renderRow: (e: T) => ReactNode; summary?: (l: T[]) => ReactNode; sub?: (l: T[]) => string | null | undefined;
  unit: Unit; storageKey: string; expandAll?: boolean; noneLabel?: string;
}) {
  const [open, setOpen] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(storageKey) ?? '[]'); } catch { return []; } });
  const store = (n: string[]) => { setOpen(n); localStorage.setItem(storageKey, JSON.stringify(n)); };
  const toggle = (k: string) => store(open.includes(k) ? open.filter((x) => x !== k) : [...open, k]);
  const isOpen = (k: string) => !!expandAll || open.includes(k);

  const tree = areaTree(areas);
  const known = new Set(areas.filter((a) => !a.archived).map((a) => a.id));
  const groups = tree.map(({ area, children }) => {
    const own = entries.filter((e) => areaOf(e) === area.id);
    const subs = children.map((c) => ({ area: c, list: entries.filter((e) => areaOf(e) === c.id) })).filter((s) => s.list.length);
    return { area, own, subs, all: [...own, ...subs.flatMap((s) => s.list)] };
  }).filter((g) => g.all.length);
  const none = entries.filter((e) => { const a = areaOf(e); return !a || !known.has(a); });
  const allKeys = [...groups.flatMap((g) => [g.area.id, ...g.subs.map((s) => s.area.id)]), ...(none.length ? ['_none'] : [])];
  const allOpen = allKeys.length > 0 && allKeys.every((k) => open.includes(k));

  const call = (a: MaintenanceArea, size = 34) => {
    const c = a.contactId ? contacts?.get(a.contactId) : undefined;
    return c?.phone && !c.archived ? (
      <a className="rounded-full bg-ios-green/15 text-ios-green flex items-center justify-center shrink-0" style={{ width: size, height: size }}
        href={telHref(c.phone)} aria-label={`Zavolat ${c.name}`} title={`${c.name} · ${c.phone}`} onClick={(e) => e.stopPropagation()}><Phone size={size > 30 ? 17 : 15} /></a>
    ) : null;
  };
  const subText = (l: T[], extra?: string | null) => [extra, sub?.(l)].filter(Boolean).join(' · ') || undefined;

  return (
    <>
      {!expandAll && allKeys.length > 1 && (
        <div className="flex justify-end -mb-1 mt-2">
          <button className="btn-plain h-8 px-2 text-[13px]" onClick={() => store(allOpen ? [] : allKeys)}>
            {allOpen ? <><ChevronsDownUp size={15} /> Sbalit vše</> : <><ChevronsUpDown size={15} /> Rozbalit vše</>}
          </button>
        </div>
      )}
      {groups.map((g) => (
        <GroupCard key={g.area.id} title={g.area.name} icon={g.area.icon} color={g.area.color} count={g.all.length} unit={unit}
          value={summary?.(g.all)} open={isOpen(g.area.id)} onToggle={() => toggle(g.area.id)} aside={call(g.area)}
          sub={subText(g.all, g.subs.length ? g.subs.map((s) => s.area.name).join(', ') : null)}>
          {g.own.map(renderRow)}
          {g.subs.map((s) => {
            const so = isOpen(s.area.id);
            return (
              <div key={s.area.id}>
                <div className="flex items-center gap-2 pr-3 bg-ios-gray6/60">
                  <button className="flex-1 min-w-0 flex items-center gap-2.5 pl-4 py-2.5 text-left" aria-expanded={so} onClick={() => toggle(s.area.id)}>
                    <ChevronRight size={16} className={cx('text-ios-gray3 shrink-0 transition-transform', so && 'rotate-90')} />
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.area.color }} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold truncate">{s.area.name}</span>
                      <span className="block text-[12px] text-ios-gray truncate">{[`${s.list.length} ${word(s.list.length, unit)}`, sub?.(s.list)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="text-[13px] font-medium shrink-0">{summary?.(s.list)}</span>
                  </button>
                  {call(s.area, 30)}
                </div>
                {so && <div className="divide-ios">{s.list.map(renderRow)}</div>}
              </div>
            );
          })}
        </GroupCard>
      ))}
      {none.length > 0 && (
        <GroupCard title={noneLabel} count={none.length} unit={unit} value={summary?.(none)} sub={subText(none)} open={isOpen('_none')} onToggle={() => toggle('_none')}>
          {none.map(renderRow)}
        </GroupCard>
      )}
    </>
  );
}
