import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Phone } from 'lucide-react';
import { useState } from 'react';
import { GroupCard } from '../../components/GroupCard';
import { telHref } from '../../components/ContactCard';
import { cx } from '../../components/ui';
import type { Contact, Item, MaintenanceArea, MaintenanceTask, Room } from '../../db/types';
import { areaTree } from '../../lib/areas';
import { dueBucket } from '../../lib/schedule';
import { TaskRow } from './TaskRow';

const KEY = 'udrzba.open';
const unit = (n: number) => (n === 1 ? 'úkol' : n >= 2 && n <= 4 ? 'úkoly' : 'úkolů');

/** Úkoly údržby v rozbalovacích oblastech (Dům, Zahrada, Wellness…) a podoblastech (Tepelné čerpadlo, Sauna…). */
export function AreaGroups({ tasks, areas, items, rooms, contacts, onComplete, expandAll }: {
  tasks: MaintenanceTask[]; areas: MaintenanceArea[]; contacts?: Map<string, Contact>;
  items: Map<string, Item>; rooms: Map<string, Room>; onComplete: (t: MaintenanceTask) => void; expandAll?: boolean;
}) {
  const [open, setOpen] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } });
  const store = (n: string[]) => { setOpen(n); localStorage.setItem(KEY, JSON.stringify(n)); };
  const toggle = (k: string) => store(open.includes(k) ? open.filter((x) => x !== k) : [...open, k]);
  const isOpen = (k: string) => !!expandAll || open.includes(k);
  const sortTasks = (l: MaintenanceTask[]) => [...l].sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9') || a.title.localeCompare(b.title, 'cs'));

  const tree = areaTree(areas);
  const known = new Set(areas.filter((a) => !a.archived).map((a) => a.id));
  const groups = tree.map(({ area, children }) => {
    const own = tasks.filter((t) => t.areaId === area.id);
    const subs = children.map((c) => ({ area: c, tasks: sortTasks(tasks.filter((t) => t.areaId === c.id)) })).filter((s) => s.tasks.length);
    return { key: area.id, area, own: sortTasks(own), subs, all: [...own, ...subs.flatMap((s) => s.tasks)] };
  }).filter((g) => g.all.length);
  const none = sortTasks(tasks.filter((t) => !t.areaId || !known.has(t.areaId)));
  const allKeys = [...groups.flatMap((g) => [g.key, ...g.subs.map((s) => s.area.id)]), ...(none.length ? ['_none'] : [])];
  const allOpen = allKeys.every((k) => open.includes(k));

  const summary = (l: MaintenanceTask[]) => {
    const over = l.filter((t) => dueBucket(t) === 'overdue').length;
    const soon = l.filter((t) => ['today', 'week'].includes(dueBucket(t))).length;
    return over ? <span className="text-ios-red">{over} po termínu</span> : soon ? <span className="text-ios-orange">{soon} brzy</span> : null;
  };
  const firms = (l: MaintenanceTask[]) => l.filter((t) => t.performer === 'firm' && t.status === 'active').length;
  const call = (a: MaintenanceArea, size = 34) => {
    const c = a.contactId ? contacts?.get(a.contactId) : undefined;
    return c?.phone && !c.archived ? (
      <a className="rounded-full bg-ios-green/15 text-ios-green flex items-center justify-center shrink-0" style={{ width: size, height: size }}
        href={telHref(c.phone)} aria-label={`Zavolat ${c.name}`} title={`${c.name} · ${c.phone}`} onClick={(e) => e.stopPropagation()}><Phone size={size > 30 ? 17 : 15} /></a>
    ) : null;
  };
  const row = (t: MaintenanceTask) => <TaskRow key={t.id} task={t} items={items} rooms={rooms} hideArea onComplete={onComplete} />;

  return (
    <>
      {!expandAll && allKeys.length > 0 && (
        <div className="flex justify-end -mb-1 mt-2">
          <button className="btn-plain h-8 px-2 text-[13px]" onClick={() => store(allOpen ? [] : allKeys)}>
            {allOpen ? <><ChevronsDownUp size={15} /> Sbalit vše</> : <><ChevronsUpDown size={15} /> Rozbalit vše</>}
          </button>
        </div>
      )}
      {groups.map((g) => {
        const nf = firms(g.all);
        return (
          <GroupCard key={g.key} title={g.area.name} icon={g.area.icon} color={g.area.color} count={g.all.length} unit={['úkol', 'úkoly', 'úkolů']}
            value={summary(g.all)} open={isOpen(g.key)} onToggle={() => toggle(g.key)} aside={call(g.area)}
            sub={[g.subs.length ? g.subs.map((s) => s.area.name).join(', ') : null, nf ? `servis ${nf}×` : null].filter(Boolean).join(' · ') || undefined}>
            {g.own.map(row)}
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
                        <span className="block text-[12px] text-ios-gray truncate">{s.tasks.length} {unit(s.tasks.length)}{firms(s.tasks) ? ` · servis ${firms(s.tasks)}×` : ''}</span>
                      </span>
                      <span className="text-[13px] font-medium shrink-0">{summary(s.tasks)}</span>
                    </button>
                    {call(s.area, 30)}
                  </div>
                  {so && <div className="divide-ios">{s.tasks.map(row)}</div>}
                </div>
              );
            })}
          </GroupCard>
        );
      })}
      {none.length > 0 && (
        <GroupCard title="Bez oblasti" count={none.length} unit={['úkol', 'úkoly', 'úkolů']} value={summary(none)} open={isOpen('_none')} onToggle={() => toggle('_none')}>
          {none.map(row)}
        </GroupCard>
      )}
    </>
  );
}
