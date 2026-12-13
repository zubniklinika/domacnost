import { ArrowDown, ArrowUp, ChevronRight, DoorOpen, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Thumb } from '../../components/Attachments';
import { Fab } from '../../components/Layout';
import { Empty, IconBadge, Page, PageHeader, Segmented, cx } from '../../components/ui';
import { db } from '../../db/db';
import type { Room } from '../../db/types';
import { fmtMoney, nowIso } from '../../lib/format';
import { roomDescendants, useItems, useRooms } from '../../lib/hooks';
import { totals } from '../../lib/inventory';
import { RoomForm } from './RoomForm';

export default function Rooms() {
  const rooms = useRooms();
  const items = useItems();
  const nav = useNavigate();
  const [edit, setEdit] = useState<Room | null | undefined>(undefined);
  const [parentFor, setParentFor] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'cards'>('list');
  const [reorder, setReorder] = useState(false);

  if (!rooms || !items) return <Page><PageHeader back="/inventar?podle=rooms" title="Místnosti" /></Page>;
  const stats = (r: Room) => {
    const ids = roomDescendants(r.id, rooms);
    return totals(items.filter((i) => i.roomId && ids.has(i.roomId)));
  };
  const top = rooms.filter((r) => !r.parentId || !rooms.some((x) => x.id === r.parentId));
  const children = (id: string) => rooms.filter((r) => r.parentId === id);

  const move = async (r: Room, dir: -1 | 1) => {
    const sibs = rooms.filter((x) => (x.parentId ?? null) === (r.parentId ?? null));
    const i = sibs.findIndex((x) => x.id === r.id);
    const j = i + dir;
    if (j < 0 || j >= sibs.length) return;
    const arr = [...sibs];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    await db.transaction('rw', db.rooms, async () => {
      for (let k = 0; k < arr.length; k++) await db.rooms.update(arr[k].id, { order: k, updatedAt: nowIso() });
    });
  };

  const renderRow = (r: Room, depth: number): JSX.Element => {
    const s = stats(r);
    return (
      <div key={r.id}>
        <div className="row-link" style={{ paddingLeft: 16 + depth * 24 }} onClick={() => !reorder && nav(`/mistnosti/${r.id}`)}>
          {r.photoId ? <Thumb fileId={r.photoId} className="w-9 h-9 rounded-lg shrink-0" /> : <IconBadge icon={r.icon} color={r.color} size={36} />}
          <div className="flex-1 min-w-0">
            <div className="text-[15px] truncate">{r.name}</div>
            <div className="text-[12px] text-ios-gray">{s.count} položek{s.market ? ` · ${fmtMoney(s.market)}` : ''}</div>
          </div>
          {reorder ? (
            <div className="flex">
              <button className="btn-icon" onClick={(e) => { e.stopPropagation(); move(r, -1); }}><ArrowUp size={17} /></button>
              <button className="btn-icon" onClick={(e) => { e.stopPropagation(); move(r, 1); }}><ArrowDown size={17} /></button>
            </div>
          ) : (
            <>
              <button className="btn-icon text-ios-gray" onClick={(e) => { e.stopPropagation(); setParentFor(null); setEdit(r); }} aria-label="Upravit"><Pencil size={16} /></button>
              <ChevronRight size={18} className="text-ios-gray3" />
            </>
          )}
        </div>
        {children(r.id).map((c) => renderRow(c, depth + 1))}
      </div>
    );
  };

  return (
    <Page>
      <PageHeader back="/inventar?podle=rooms" title="Místnosti" subtitle={`${rooms.length} místností a prostor`}
        actions={<>
          <button className={cx('btn-plain h-9 text-[14px]', reorder && 'bg-ios-blue/10')} onClick={() => setReorder(!reorder)}>{reorder ? 'Hotovo' : 'Pořadí'}</button>
          <button className="btn-primary hidden md:inline-flex" onClick={() => { setParentFor(null); setEdit(null); }}><Plus size={18} /> Místnost</button>
        </>} />
      <div className="mt-2"><Segmented value={view} onChange={setView} options={[{ value: 'list', label: 'Seznam' }, { value: 'cards', label: 'Karty' }]} /></div>

      {rooms.length === 0 ? (
        <div className="mt-6"><Empty icon={<DoorOpen size={24} />} title="Žádné místnosti" action={<button className="btn-primary" onClick={() => setEdit(null)}>Přidat místnost</button>} /></div>
      ) : view === 'list' ? (
        <div className="card overflow-hidden divide-ios mt-4">{top.map((r) => renderRow(r, 0))}</div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-4">
          {rooms.map((r) => {
            const s = stats(r);
            return (
              <button key={r.id} className="card overflow-hidden text-left hover:shadow-md transition" onClick={() => nav(`/mistnosti/${r.id}`)}>
                <div className="aspect-[16/10]" style={{ background: (r.color ?? '#8e8e93') + '18' }}>
                  {r.photoId ? <Thumb fileId={r.photoId} className="w-full h-full" /> : <div className="w-full h-full flex items-center justify-center"><IconBadge icon={r.icon} color={r.color} size={44} /></div>}
                </div>
                <div className="p-3">
                  <div className="font-medium truncate">{r.name}</div>
                  <div className="text-[12px] text-ios-gray">{s.count} položek · {fmtMoney(s.market)}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      <Fab onClick={() => { setParentFor(null); setEdit(null); }}><Plus size={26} /></Fab>
      <RoomForm open={edit !== undefined} onClose={() => setEdit(undefined)} room={edit} parentId={parentFor} />
    </Page>
  );
}
