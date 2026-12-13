import { useLiveQuery } from 'dexie-react-hooks';
import { ClipboardList, DoorOpen, FileText, Wrench } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Empty, IconBadge, List, Page, PageHeader, Row, SearchInput, Section } from '../components/ui';
import { db } from '../db/db';
import { fmtDate, norm } from '../lib/format';
import { useCategories, useItems, useMap, useRooms } from '../lib/hooks';
import { itemMatchesQuery } from '../lib/inventory';
import { SERVICE_TYPE_LABELS } from '../lib/labels';
import { ItemRow } from './inventory/ItemCard';

/** Globální vyhledávání napříč inventářem, místnostmi, údržbou, servisem a dokumenty. */
export default function SearchPage() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const items = useItems() ?? [];
  const rooms = useRooms() ?? []; const roomMap = useMap(rooms);
  const cats = useCategories() ?? []; const catMap = useMap(cats);
  const itemMap = useMap(items);
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.archived).toArray()) ?? [];
  const services = useLiveQuery(() => db.services.filter((t) => !t.archived).toArray()) ?? [];
  const docs = useLiveQuery(() => db.documents.filter((t) => !t.archived).toArray()) ?? [];
  const n = norm(q.trim());
  const has = (s: string) => norm(s).includes(n);

  const rItems = n ? items.filter((i) => itemMatchesQuery(i, q, roomMap, catMap)).slice(0, 30) : [];
  const rRooms = n ? rooms.filter((r) => has(r.name)) : [];
  const rCats = n ? cats.filter((c) => has(c.name)) : [];
  const rTasks = n ? tasks.filter((t) => has([t.title, t.description, t.area, t.assignee, t.itemId && itemMap.get(t.itemId)?.name].join(' '))).slice(0, 15) : [];
  const rSvc = n ? services.filter((s) => has([s.fault, s.repair, s.technician, s.note, s.itemId && itemMap.get(s.itemId)?.name].join(' '))).slice(0, 15) : [];
  const rDocs = n ? docs.filter((d) => has([d.name, d.note].join(' '))).slice(0, 15) : [];
  const total = rItems.length + rRooms.length + rCats.length + rTasks.length + rSvc.length + rDocs.length;

  return (
    <Page>
      <PageHeader title="Hledat" />
      <div className="mt-2"><SearchInput value={q} onChange={setQ} autoFocus placeholder="Název, značka, model, výrobní číslo, kategorie, místnost…" /></div>
      {!n ? <p className="text-[14px] text-ios-gray mt-4 px-2">Hledá se v inventáři (název, značka, model, výrobní a sériové číslo, kategorie, místnost, vlastní pole), v místnostech, údržbě, servisu a dokumentech. Na diakritice nezáleží.</p>
        : total === 0 ? <div className="mt-4"><Empty title="Nic nenalezeno" text={`Pro „${q}“ nebyly nalezeny žádné výsledky.`} /></div> : (
          <>
            {rItems.length > 0 && <Section title={`Inventář (${rItems.length})`}><List>{rItems.map((i) => <ItemRow key={i.id} item={i} rooms={roomMap} cats={catMap} />)}</List></Section>}
            {(rRooms.length > 0 || rCats.length > 0) && (
              <Section title="Místnosti a kategorie"><List>
                {rRooms.map((r) => <Row key={r.id} icon={<DoorOpen size={16} />} iconColor={r.color} title={r.name} subtitle="Místnost" onClick={() => nav(`/mistnosti/${r.id}`)} />)}
                {rCats.map((c) => <Row key={c.id} icon={<IconBadge icon={c.icon} color={c.color} size={32} />} iconColor="transparent" title={c.name} subtitle="Kategorie" onClick={() => nav(`/inventar?kategorie=${c.id}`)} />)}
              </List></Section>
            )}
            {rTasks.length > 0 && <Section title="Údržba"><List>{rTasks.map((t) => <Row key={t.id} icon={<ClipboardList size={16} />} iconColor="#5856d6" title={t.title} subtitle={t.itemId ? itemMap.get(t.itemId)?.name : t.area} onClick={() => nav(`/udrzba/${t.id}`)} />)}</List></Section>}
            {rSvc.length > 0 && <Section title="Servis"><List>{rSvc.map((s) => <Row key={s.id} icon={<Wrench size={16} />} iconColor="#ff9500" title={s.itemId ? itemMap.get(s.itemId)?.name ?? 'Servis' : 'Servis'} subtitle={`${fmtDate(s.date)} · ${SERVICE_TYPE_LABELS[s.type]}`} onClick={() => nav(`/servis/${s.id}`)} />)}</List></Section>}
            {rDocs.length > 0 && <Section title="Dokumenty"><List>{rDocs.map((d) => <Row key={d.id} icon={<FileText size={16} />} iconColor="#ff3b30" title={d.name} subtitle={fmtDate(d.date)} onClick={() => nav('/dokumenty')} />)}</List></Section>}
          </>
        )}
    </Page>
  );
}
