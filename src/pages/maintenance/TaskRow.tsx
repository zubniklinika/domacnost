import { Building2, Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Item, MaintenanceArea, MaintenanceTask, Room } from '../../db/types';
import { areaPath } from '../../lib/areas';
import { fmtRelative } from '../../lib/format';
import { roomPath } from '../../lib/hooks';
import { FREQUENCY_LABELS } from '../../lib/labels';
import { dueBucket } from '../../lib/schedule';
import { BUCKET_COLORS } from './TaskDetail';

export function TaskRow({ task, items, rooms, areas, hideArea, onComplete }: { task: MaintenanceTask; items: Map<string, Item>; rooms: Map<string, Room>; areas?: Map<string, MaintenanceArea>; hideArea?: boolean; onComplete?: (t: MaintenanceTask) => void }) {
  const nav = useNavigate();
  const b = dueBucket(task);
  const item = task.itemId ? items.get(task.itemId) : undefined;
  return (
    <div className="row-link" onClick={() => nav(`/udrzba/${task.id}`)}>
      {onComplete && task.status === 'active' ? (
        <button className="w-7 h-7 rounded-full border-2 border-ios-gray3 hover:border-ios-green hover:bg-ios-green/10 flex items-center justify-center shrink-0 group"
          onClick={(e) => { e.stopPropagation(); onComplete(task); }} aria-label="Provedeno">
          <Check size={15} className="text-ios-green opacity-0 group-hover:opacity-100" />
        </button>
      ) : <span className="w-2.5 h-2.5 rounded-full shrink-0 mx-2" style={{ background: BUCKET_COLORS[b] }} />}
      <div className="flex-1 min-w-0">
        <div className="text-[15px] truncate">{task.performer === 'firm' && <Building2 size={13} className="inline -mt-0.5 mr-1 text-ios-indigo" aria-label="Servisní firma" />}{task.title}</div>
        <div className="text-[12px] text-ios-gray truncate">
          {[hideArea ? item?.name : item?.name ?? ((areas && areaPath(task.areaId, areas)) || task.area), roomPath(task.roomId, rooms), FREQUENCY_LABELS[task.frequency], task.assignee].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div className="text-[13px] shrink-0 font-medium" style={{ color: BUCKET_COLORS[b] }}>
        {task.status === 'active' ? fmtRelative(task.nextDue) : task.status === 'paused' ? 'Pozastaveno' : 'Hotovo'}
      </div>
    </div>
  );
}
