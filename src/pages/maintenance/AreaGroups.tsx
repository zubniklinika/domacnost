import { useState } from 'react';
import { GroupCard } from '../../components/GroupCard';
import type { Item, MaintenanceArea, MaintenanceTask, Room } from '../../db/types';
import { areaTree } from '../../lib/areas';
import { dueBucket } from '../../lib/schedule';
import { TaskRow } from './TaskRow';

const KEY = 'udrzba.closed';

/** Úkoly údržby rozdělené podle oblastí (Dům, Zahrada, Wellness…) a podoblastí. */
export function AreaGroups({ tasks, areas, items, rooms, onComplete, expandAll }: {
  tasks: MaintenanceTask[]; areas: MaintenanceArea[];
  items: Map<string, Item>; rooms: Map<string, Room>; onComplete: (t: MaintenanceTask) => void; expandAll?: boolean;
}) {
  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } });
  const toggle = (k: string) => {
    const n = closed.includes(k) ? closed.filter((x) => x !== k) : [...closed, k];
    setClosed(n); localStorage.setItem(KEY, JSON.stringify(n));
  };
  const sortTasks = (l: MaintenanceTask[]) => [...l].sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9') || a.title.localeCompare(b.title, 'cs'));

  const tree = areaTree(areas);
  const known = new Set(areas.filter((a) => !a.archived).map((a) => a.id));
  const groups = tree.map(({ area, children }) => {
    const own = tasks.filter((t) => t.areaId === area.id);
    const subs = children.map((c) => ({ area: c, tasks: sortTasks(tasks.filter((t) => t.areaId === c.id)) })).filter((s) => s.tasks.length);
    return { key: area.id, area, own: sortTasks(own), subs, all: [...own, ...subs.flatMap((s) => s.tasks)] };
  }).filter((g) => g.all.length);
  const none = sortTasks(tasks.filter((t) => !t.areaId || !known.has(t.areaId)));

  const summary = (l: MaintenanceTask[]) => {
    const over = l.filter((t) => dueBucket(t) === 'overdue').length;
    const soon = l.filter((t) => ['today', 'week'].includes(dueBucket(t))).length;
    return over ? <span className="text-ios-red">{over} po termínu</span> : soon ? <span className="text-ios-orange">{soon} brzy</span> : null;
  };
  const row = (t: MaintenanceTask) => <TaskRow key={t.id} task={t} items={items} rooms={rooms} hideArea onComplete={onComplete} />;

  return (
    <>
      {groups.map((g) => (
        <GroupCard key={g.key} title={g.area.name} icon={g.area.icon} color={g.area.color} count={g.all.length} unit={['úkol', 'úkoly', 'úkolů']}
          value={summary(g.all)} open={expandAll || !closed.includes(g.key)} onToggle={() => toggle(g.key)}
          sub={g.subs.length ? g.subs.map((s) => s.area.name).join(', ') : undefined}>
          {g.own.map(row)}
          {g.subs.map((s) => (
            <div key={s.area.id}>
              <div className="flex items-center gap-2 px-4 pt-3 pb-1 bg-ios-gray6/60">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.area.color }} />
                <span className="text-[13px] font-semibold text-ios-gray truncate">{s.area.name}</span>
                <span className="text-[12px] text-ios-gray2 shrink-0">{s.tasks.length}</span>
              </div>
              <div className="divide-ios">{s.tasks.map(row)}</div>
            </div>
          ))}
        </GroupCard>
      ))}
      {none.length > 0 && (
        <GroupCard title="Bez oblasti" count={none.length} unit={['úkol', 'úkoly', 'úkolů']} value={summary(none)} open={expandAll || !closed.includes('_none')} onToggle={() => toggle('_none')}>
          {none.map(row)}
        </GroupCard>
      )}
    </>
  );
}
