import { AreaTree } from '../../components/AreaTree';
import type { Contact, Item, MaintenanceArea, MaintenanceTask, Room } from '../../db/types';
import { dueBucket } from '../../lib/schedule';
import { TaskRow } from './TaskRow';

const sortTasks = (l: MaintenanceTask[]) => [...l].sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9') || a.title.localeCompare(b.title, 'cs'));

export const taskSummary = (l: MaintenanceTask[]) => {
  const over = l.filter((t) => dueBucket(t) === 'overdue').length;
  const soon = l.filter((t) => ['today', 'week'].includes(dueBucket(t))).length;
  return over ? <span className="text-ios-red">{over} po termínu</span> : soon ? <span className="text-ios-orange">{soon} brzy</span> : null;
};

/** Úkoly údržby v rozbalovacích oblastech (Dům, Zahrada, Wellness…) a podoblastech (Tepelné čerpadlo, Sauna…). */
export function AreaGroups({ tasks, areas, items, rooms, contacts, onComplete, expandAll }: {
  tasks: MaintenanceTask[]; areas: MaintenanceArea[]; contacts?: Map<string, Contact>;
  items: Map<string, Item>; rooms: Map<string, Room>; onComplete: (t: MaintenanceTask) => void; expandAll?: boolean;
}) {
  const firms = (l: MaintenanceTask[]) => { const n = l.filter((t) => t.performer === 'firm' && t.status === 'active').length; return n ? `servis ${n}×` : null; };
  return (
    <AreaTree entries={sortTasks(tasks)} areaOf={(t) => t.areaId} areas={areas} contacts={contacts} unit={['úkol', 'úkoly', 'úkolů']}
      storageKey="udrzba.open" expandAll={expandAll} summary={taskSummary} sub={firms}
      renderRow={(t) => <TaskRow key={t.id} task={t} items={items} rooms={rooms} hideArea onComplete={onComplete} />} />
  );
}
