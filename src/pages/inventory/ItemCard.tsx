import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { Thumb } from '../../components/Attachments';
import { IconBadge } from '../../components/ui';
import { db } from '../../db/db';
import type { Category, Item, Room } from '../../db/types';
import { fmtMoney } from '../../lib/format';
import { roomPath } from '../../lib/hooks';

function useCover(item: Item) {
  return useLiveQuery(async () => {
    if (item.coverPhotoId) { const d = await db.documents.get(item.coverPhotoId); if (d && !d.archived) return d.fileId; }
    const first = await db.documents.where('itemId').equals(item.id).filter((d) => d.category === 'photo' && !d.archived).first();
    return first?.fileId ?? null;
  }, [item.id, item.coverPhotoId]);
}

export function ItemCardTile({ item, rooms, cats }: { item: Item; rooms: Map<string, Room>; cats: Map<string, Category> }) {
  const nav = useNavigate();
  const cover = useCover(item);
  const cat = item.categoryId ? cats.get(item.categoryId) : undefined;
  return (
    <button onClick={() => nav(`/inventar/${item.id}`)} className="card overflow-hidden text-left hover:shadow-md transition active:scale-[0.99]">
      <div className="aspect-[4/3] bg-ios-gray6 relative">
        {cover ? <Thumb fileId={cover} className="w-full h-full" /> : (
          <div className="w-full h-full flex items-center justify-center" style={{ background: (cat?.color ?? '#8e8e93') + '18' }}>
            <IconBadge icon={cat?.icon} color={cat?.color} size={44} />
          </div>
        )}
      </div>
      <div className="p-3">
        <div className="font-medium text-[15px] truncate">{item.name}</div>
        <div className="text-[12px] text-ios-gray truncate">{[item.brand, item.model].filter(Boolean).join(' ') || cat?.name || '—'}</div>
        <div className="flex items-center justify-between mt-1.5 text-[12px]">
          <span className="text-ios-gray truncate">{roomPath(item.roomId, rooms) || 'Bez místnosti'}</span>
          <span className="font-medium shrink-0 ml-2">{item.marketValue != null ? fmtMoney(item.marketValue) : item.purchasePrice != null ? fmtMoney(item.purchasePrice) : ''}</span>
        </div>
      </div>
    </button>
  );
}

export function ItemRow({ item, rooms, cats, selectable, selected, onToggle }: {
  item: Item; rooms: Map<string, Room>; cats: Map<string, Category>;
  selectable?: boolean; selected?: boolean; onToggle?: () => void;
}) {
  const nav = useNavigate();
  const cover = useCover(item);
  const cat = item.categoryId ? cats.get(item.categoryId) : undefined;
  return (
    <div className="row-link" onClick={() => (selectable ? onToggle?.() : nav(`/inventar/${item.id}`))}>
      {selectable && <input type="checkbox" checked={!!selected} readOnly className="w-5 h-5 accent-ios-blue" />}
      {cover ? <Thumb fileId={cover} className="w-10 h-10 rounded-lg shrink-0" /> : <IconBadge icon={cat?.icon} color={cat?.color} size={40} />}
      <div className="flex-1 min-w-0">
        <div className="text-[15px] truncate">{item.name}</div>
        <div className="text-[12px] text-ios-gray truncate">
          {[[item.brand, item.model].filter(Boolean).join(' '), roomPath(item.roomId, rooms), cat?.name].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-[14px]">{item.marketValue != null ? fmtMoney(item.marketValue) : <span className="text-ios-gray3">—</span>}</div>
        {item.purchasePrice != null && <div className="text-[11px] text-ios-gray">pořízeno {fmtMoney(item.purchasePrice)}</div>}
      </div>
    </div>
  );
}
