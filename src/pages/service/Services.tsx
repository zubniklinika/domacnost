import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, CalendarClock, Plus, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Fab } from '../../components/Layout';
import { Empty, List, Page, PageHeader, Row, SearchInput, Section, Segmented, Select, Stat } from '../../components/ui';
import { db } from '../../db/db';
import type { ServiceType } from '../../db/types';
import { fmtDate, fmtMoney, fmtRelative, norm, sum, today } from '../../lib/format';
import { useItems, useMap } from '../../lib/hooks';
import { SERVICE_TYPE_COLORS, SERVICE_TYPE_LABELS } from '../../lib/labels';

export default function Services() {
  const nav = useNavigate();
  const services = useLiveQuery(() => db.services.filter((s) => !s.archived).toArray());
  const items = useItems(true) ?? [];
  const itemMap = useMap(items);
  const contacts = useMap(useLiveQuery(() => db.contacts.toArray()));
  const [type, setType] = useState<ServiceType | 'all'>('all');
  const [q, setQ] = useState('');
  const [fItem, setFItem] = useState('');

  const list = useMemo(() => (services ?? [])
    .filter((s) => (type === 'all' || s.type === type) && (!fItem || s.itemId === fItem))
    .filter((s) => !q || norm([s.itemId && itemMap.get(s.itemId)?.name, s.fault, s.repair, s.technician, s.contactId && contacts.get(s.contactId)?.name, s.note].join(' ')).includes(norm(q)))
    .sort((a, b) => b.date.localeCompare(a.date)), [services, type, fItem, q, itemMap, contacts]);

  const upcoming = (services ?? []).filter((s) => s.nextServiceDate && s.nextServiceDate >= today())
    .sort((a, b) => a.nextServiceDate!.localeCompare(b.nextServiceDate!))
    // pouze nejnovější doporučení pro každé zařízení
    .filter((s, i, arr) => !s.itemId || arr.findIndex((x) => x.itemId === s.itemId) === i);
  const year = today().slice(0, 4);
  const yearCost = sum((services ?? []).filter((s) => s.date.startsWith(year)).map((s) => s.cost));

  return (
    <Page>
      <PageHeader title="Servis" subtitle="Servisní zásahy, revize, prohlídky a opravy"
        actions={<>
          <button className="btn-secondary h-9 text-[14px]" onClick={() => nav('/servis/firmy')}><Building2 size={16} /> <span className="hidden sm:inline">Servisní firmy</span></button>
          <button className="btn-primary hidden md:inline-flex" onClick={() => nav('/servis/novy')}><Plus size={18} /> Nový zásah</button>
        </>} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
        <Stat label="Zásahů celkem" value={(services ?? []).length} />
        <Stat label={`Náklady ${year}`} value={fmtMoney(yearCost)} />
        <Stat label="Mimořádné opravy" value={(services ?? []).filter((s) => s.type === 'repair').length} color="#ff3b30" />
        <Stat label="Plánované prohlídky" value={upcoming.length} color="#007aff" />
      </div>

      {upcoming.length > 0 && (
        <Section title="Blížící se doporučený servis">
          <List>
            {upcoming.slice(0, 6).map((s) => (
              <Row key={s.id} icon={<CalendarClock size={16} />} iconColor="#007aff" title={s.itemId ? itemMap.get(s.itemId)?.name ?? '—' : 'Servis'}
                subtitle={s.contactId ? contacts.get(s.contactId)?.name : SERVICE_TYPE_LABELS[s.type]} right={fmtRelative(s.nextServiceDate)}
                onClick={() => nav(`/servis/novy?polozka=${s.itemId ?? ''}&typ=inspection`)} />
            ))}
          </List>
        </Section>
      )}

      <div className="space-y-2.5 mt-6">
        <SearchInput value={q} onChange={setQ} placeholder="Hledat v servisní historii…" />
        <div className="flex flex-wrap gap-2 items-center">
          <Segmented value={type} onChange={setType} options={[{ value: 'all', label: 'Vše' }, ...Object.entries(SERVICE_TYPE_LABELS).map(([k, l]) => ({ value: k as ServiceType, label: l }))]} />
          <Select value={fItem} onChange={setFItem} className="w-auto h-8 text-[13px] ml-auto">
            <option value="">Všechna zařízení</option>
            {items.filter((i) => (services ?? []).some((s) => s.itemId === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </div>
      </div>

      <Section title={`Servisní historie (${list.length}) · ${fmtMoney(sum(list.map((s) => s.cost)))}`}>
        {services && services.length === 0 ? (
          <Empty icon={<Wrench size={24} />} title="Žádné servisní záznamy" text="Evidujte opravy, revize a servisní prohlídky zařízení." action={<button className="btn-primary" onClick={() => nav('/servis/novy')}>Nový zásah</button>} />
        ) : list.length === 0 ? <Empty title="Nic nenalezeno" /> : (
          <List>
            {list.map((s) => (
              <Row key={s.id} onClick={() => nav(`/servis/${s.id}`)} icon={<Wrench size={16} />} iconColor={SERVICE_TYPE_COLORS[s.type]}
                title={s.itemId ? itemMap.get(s.itemId)?.name ?? '—' : (s.fault || s.repair || 'Servis')}
                subtitle={[fmtDate(s.date), SERVICE_TYPE_LABELS[s.type], s.contactId && contacts.get(s.contactId)?.name].filter(Boolean).join(' · ')}
                right={fmtMoney(s.cost)} />
            ))}
          </List>
        )}
      </Section>
      <Fab onClick={() => nav('/servis/novy')}><Plus size={26} /></Fab>
    </Page>
  );
}
