import { Camera, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Thumb } from '../../components/Attachments';
import { ColorPicker, Field, IconBadge, IconPicker, Select, Sheet, TextArea, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { Room } from '../../db/types';
import { storeFile } from '../../lib/files';
import { roomDescendants, roomPath, useMap, useRooms } from '../../lib/hooks';
import { saveRoom } from '../../lib/repo';

export function RoomForm({ open, onClose, room, parentId }: { open: boolean; onClose: () => void; room?: Room | null; parentId?: string | null }) {
  const rooms = useRooms() ?? [];
  const map = useMap(rooms);
  const { toast } = useUI();
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [icon, setIcon] = useState('home');
  const [color, setColor] = useState('#007aff');
  const [note, setNote] = useState('');
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(room?.name ?? ''); setParent(room?.parentId ?? parentId ?? ''); setIcon(room?.icon ?? 'home');
    setColor(room?.color ?? '#007aff'); setNote(room?.note ?? ''); setPhotoId(room?.photoId ?? null); setErr('');
  }, [open, room, parentId]);

  const forbidden = room ? roomDescendants(room.id, rooms) : new Set<string>();

  const save = async () => {
    if (!name.trim()) { setErr('Zadejte název'); return; }
    const dup = rooms.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase() && (r.parentId ?? '') === parent && r.id !== room?.id);
    if (dup) { setErr('Místnost s tímto názvem už existuje'); return; }
    if (room?.photoId && room.photoId !== photoId) await db.files.delete(room.photoId);
    await saveRoom({ ...(room ?? { order: rooms.length }), id: room?.id, name: name.trim(), parentId: parent || null, icon, color, note, photoId });
    toast(room ? 'Místnost upravena' : 'Místnost přidána');
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={room ? 'Upravit místnost' : parent ? 'Nový podřízený prostor' : 'Nová místnost'}
      footer={<><button className="btn-secondary" onClick={onClose}>Zrušit</button><button className="btn-primary" onClick={save}>Uložit</button></>}>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <IconBadge icon={icon} color={color} size={44} />
          <Field label="Název" error={err} className="flex-1"><TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        </div>
        <Field label="Nadřazená místnost" hint="Pro podřízené prostory, např. Koupelny › Koupelna v patře">
          <Select value={parent} onChange={setParent}>
            <option value="">— Hlavní úroveň —</option>
            {rooms.filter((r) => !forbidden.has(r.id)).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, map)}</option>)}
          </Select>
        </Field>
        <Field label="Barva"><ColorPicker value={color} onChange={setColor} /></Field>
        <Field label="Ikona"><IconPicker value={icon} onChange={setIcon} color={color} /></Field>
        <Field label="Fotografie místnosti">
          <div className="flex items-center gap-3">
            {photoId && <Thumb fileId={photoId} className="w-20 h-16 rounded-lg" />}
            <label className="btn-secondary h-9 cursor-pointer"><Camera size={16} /> {photoId ? 'Změnit' : 'Přidat'}
              <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhotoId(await storeFile(f)); }} />
            </label>
            {photoId && <button className="btn-icon text-ios-red" onClick={() => setPhotoId(null)}><Trash2 size={16} /></button>}
          </div>
        </Field>
        <Field label="Poznámka"><TextArea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Sheet>
  );
}
