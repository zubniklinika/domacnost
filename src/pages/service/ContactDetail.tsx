import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, FolderTree, Pencil, Wrench } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ContactCard } from '../../components/ContactCard';
import { List, Page, PageHeader, Row, Section, Stat } from '../../components/ui';
import { db } from '../../db/db';
import { fmtDate, fmtMoney, fmtRelative, sum, today } from '../../lib/format';
import { useMap } from '../../lib/hooks';
import { SERVICE_TYPE_COLORS, SERVICE_TYPE_LABELS } from '../../lib/labels';
import { areaPath } from '../../lib/areas';
import { effectiveContact } from '../../lib/service';
import { ContactSheet } from './Contacts';

/** Kontakt: co má firma na starosti (oblasti, zařízení, úkoly) a historie jejích zásahů. */
export default function ContactDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const c = useLiveQuery(async () => (await db.contacts.get(id)) ?? null, [id]);
  const areas = useLiveQuery(() => db.areas.filter((a) => !a.archived).toArray()) ?? [];
  const areaMap = useMap(areas);
  const items = useLiveQuery(() => db.items.filter((i) => !i.archived).toArray()) ?? [];
  const itemMap = useMap(items);
  const contactMap = useMap(useLiveQuery(() => db.contacts.toArray()));
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.archived && t.status !== 'done').toArray()) ?? [];
  const services = (useLiveQuery(() => db.services.where('contactId').equals(id).filter((s) => !s.archived).toArray(), [id]) ?? [])
    .sort((a, b) => b.date.localeCompare(a.date));
  const [edit, setEdit] = useState(false);

  if (c === undefined) return <Page><PageHeader title="" back="/servis/firmy" /></Page>;
  if (!c) return <Page><PageHeader title="Kontakt nenalezen" back="/servis/firmy" /></Page>;

  const myAreas = areas.filter((a) => a.contactId === c.id);
  const myItems = items.filter((i) => i.contactId === c.id);
  const myTasks = tasks.filter((t) => effectiveContact(t, t.itemId ? itemMap.get(t.itemId) : undefined, areaMap, contactMap)?.contact.id === c.id && (t.performer === 'firm' || t.contactId === c.id))
    .sort((a, b) => (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9'));
  const year = today().slice(0, 4);

  return (
    <Page>
      <PageHeader back="/servis/firmy" title={c.name} subtitle={c.specialization}
        actions={<button className="btn-secondary" onClick={() => setEdit(true)}><Pencil size={16} /> <span className="hidden sm:inline">Upravit</span></button>} />
      <div className="mt-3"><ContactCard contact={c} /></div>
      {c.address && <div className="card-pad mt-3 text-[14px] break-words">{c.address}</div>}

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-4">
        <Stat label="Zásahů" value={services.length} />
        <Stat label="Náklady celkem" value={fmtMoney(sum(services.map((s) => s.cost)))} />
        <Stat label={`Náklady ${year}`} value={fmtMoney(sum(services.filter((s) => s.date.startsWith(year)).map((s) => s.cost)))} />
      </div>

      {(myAreas.length > 0 || myItems.length > 0) && (
        <Section title="Má na starosti">
          <List>
            {myAreas.map((a) => <Row key={a.id} icon={<FolderTree size={16} />} iconColor={a.color} title={areaPath(a.id, areaMap)} subtitle="Oblast údržby" onClick={() => nav('/udrzba/oblasti')} />)}
            {myItems.map((i) => <Row key={i.id} icon={<Wrench size={16} />} iconColor="#8e8e93" title={i.name} subtitle="Zařízení" onClick={() => nav(`/inventar/${i.id}`)} />)}
          </List>
        </Section>
      )}

      {myTasks.length > 0 && (
        <Section title="Plánovaný servis">
          <List>
            {myTasks.map((t) => <Row key={t.id} icon={<CalendarClock size={16} />} iconColor="#5856d6" title={t.title}
              subtitle={(t.itemId && itemMap.get(t.itemId)?.name) || areaPath(t.areaId, areaMap)} right={fmtRelative(t.nextDue)} onClick={() => nav(`/udrzba/${t.id}`)} />)}
          </List>
        </Section>
      )}

      <Section title={`Historie zásahů (${services.length})`}>
        {services.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Zatím žádné zásahy.</div> : (
          <List>
            {services.map((s) => <Row key={s.id} icon={<Wrench size={16} />} iconColor={SERVICE_TYPE_COLORS[s.type]}
              title={(s.itemId && itemMap.get(s.itemId)?.name) || s.repair || s.fault || 'Servis'}
              subtitle={[fmtDate(s.date), SERVICE_TYPE_LABELS[s.type]].join(' · ')} right={fmtMoney(s.cost)} onClick={() => nav(`/servis/${s.id}`)} />)}
          </List>
        )}
      </Section>
      {c.note && <Section title="Poznámka"><div className="card-pad whitespace-pre-wrap text-[15px] break-words">{c.note}</div></Section>}
      <ContactSheet contact={edit ? c : undefined} onClose={() => setEdit(false)} />
    </Page>
  );
}
