import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Thumb } from '../../components/Attachments';
import { Empty, IconBadge, List, Page, PageHeader, Row, Section, Select, Sheet, Stat, useUI } from '../../components/ui';
import { db } from '../../db/db';
import { fmtMoney, fmtRelative } from '../../lib/format';
import { roomDescendants, roomPath, useCategories, useItems, useMap, useRooms } from '../../lib/hooks';
import { totals } from '../../lib/inventory';
import { deleteRoom, setArchived } from '../../lib/repo';
import { ItemRow } from '../inventory/ItemCard';
import { RoomForm } from './RoomForm';

export default function RoomDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const rooms = useRooms();
  const allItems = useItems();
  const cats = useCategories();
  const roomMap = useMap(rooms);
  const catMap = useMap(cats);
  const room = useLiveQuery(async () => (await db.rooms.get(id)) ?? null, [id]);
  const tasks = useLiveQuery(() => db.tasks.where('roomId').equals(id).filter((t) => !t.archived && t.status !== 'done').toArray(), [id]) ?? [];
  const [edit, setEdit] = useState(false);
  const [sub, setSub] = useState(false);
  const [del, setDel] = useState(false);
  const [moveTo, setMoveTo] = useState('');

  if (room === undefined || !rooms || !allItems) return <Page><PageHeader title="" back="/mistnosti" /></Page>;
  if (!room) return <Page><PageHeader title="Místnost nenalezena" back="/mistnosti" /></Page>;

  const ids = roomDescendants(room.id, rooms);
  const direct = allItems.filter((i) => i.roomId === room.id);
  const nested = allItems.filter((i) => i.roomId && ids.has(i.roomId) && i.roomId !== room.id);
  const t = totals([...direct, ...nested]);
  const subs = rooms.filter((r) => r.parentId === room.id);

  const doDelete = async () => {
    await deleteRoom(room.id, moveTo || null);
    toast('Místnost smazána');
    nav('/mistnosti', { replace: true });
  };

  return (
    <Page>
      <PageHeader back="/mistnosti" title={<span className="inline-flex items-center gap-3"><IconBadge icon={room.icon} color={room.color} size={36} />{room.name}</span>}
        subtitle={room.parentId ? roomPath(room.parentId, roomMap) : undefined}
        actions={<button className="btn-secondary" onClick={() => setEdit(true)}><Pencil size={16} /> Upravit</button>} />

      {room.photoId && <div className="card overflow-hidden mt-3 max-h-72"><Thumb fileId={room.photoId} className="w-full h-72" /></div>}
      {room.note && <div className="card-pad mt-3 text-[15px] whitespace-pre-wrap">{room.note}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        <Stat label="Položek" value={t.count} />
        <Stat label="Pořizovací hodnota" value={fmtMoney(t.purchase)} />
        <Stat label="Aktuální hodnota" value={fmtMoney(t.market)} color="#007aff" />
        <Stat label="Reprodukční hodnota" value={fmtMoney(t.replacement)} color="#34c759" />
      </div>

      <Section title="Podřízené prostory" action={<button className="btn-plain h-8 text-[14px]" onClick={() => setSub(true)}><Plus size={16} /> Prostor</button>}>
        {subs.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Žádné podřízené prostory. Např. jednotlivé dětské pokoje nebo koupelny.</div> : (
          <List>{subs.map((s) => <Row key={s.id} icon={<IconBadge icon={s.icon} color={s.color} size={32} />} iconColor="transparent" title={s.name} subtitle={`${allItems.filter((i) => i.roomId && roomDescendants(s.id, rooms).has(i.roomId)).length} položek`} onClick={() => nav(`/mistnosti/${s.id}`)} />)}</List>
        )}
      </Section>

      <Section title={`Inventář (${direct.length})`} action={<button className="btn-plain h-8 text-[14px]" onClick={() => nav(`/inventar/nova?mistnost=${room.id}`)}><Plus size={16} /> Položka</button>}>
        {direct.length === 0 ? <Empty title="V místnosti nejsou žádné položky" /> : (
          <List>{direct.sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((i) => <ItemRow key={i.id} item={i} rooms={roomMap} cats={catMap} />)}</List>
        )}
      </Section>
      {nested.length > 0 && (
        <Section title={`V podřízených prostorech (${nested.length})`}>
          <List>{nested.map((i) => <ItemRow key={i.id} item={i} rooms={roomMap} cats={catMap} />)}</List>
        </Section>
      )}

      {tasks.length > 0 && (
        <Section title="Údržba">
          <List>{tasks.map((t) => <Row key={t.id} title={t.title} right={fmtRelative(t.nextDue)} onClick={() => nav(`/udrzba/${t.id}`)} />)}</List>
        </Section>
      )}

      <Section title="Správa">
        <div className="card-pad flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={async () => {
            if (await confirm({ title: 'Archivovat místnost?', message: 'Místnost se skryje z přehledů. Položky v ní zůstanou přiřazeny a místnost lze obnovit z archivu.', confirmLabel: 'Archivovat' })) {
              await setArchived('rooms', room.id, true); toast('Archivováno'); nav('/mistnosti');
            }
          }}><Archive size={16} /> Archivovat</button>
          <button className="btn-danger" onClick={() => { setMoveTo(''); setDel(true); }}><Trash2 size={16} /> Smazat místnost</button>
        </div>
      </Section>

      <RoomForm open={edit} onClose={() => setEdit(false)} room={room} />
      <RoomForm open={sub} onClose={() => setSub(false)} parentId={room.id} />
      <Sheet open={del} onClose={() => setDel(false)} title={`Smazat „${room.name}“?`}
        footer={<><button className="btn-secondary" onClick={() => setDel(false)}>Zrušit</button><button className="btn bg-ios-red text-white" onClick={doDelete}>Smazat</button></>}>
        <p className="text-[15px] mb-3">Položky ({direct.length}), úkoly a dokumenty z této místnosti budou přesunuty do zvolené místnosti. Podřízené prostory se přesunou o úroveň výš. Žádná položka se nesmaže.</p>
        <Select value={moveTo} onChange={setMoveTo}>
          <option value="">— Bez místnosti —</option>
          {rooms.filter((r) => r.id !== room.id).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}
        </Select>
      </Sheet>
    </Page>
  );
}
