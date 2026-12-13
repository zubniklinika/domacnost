import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, CalendarClock, Phone, Plus, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Fab } from '../../components/Layout';
import { Empty, List, Page, PageHeader, Row, SearchInput, Section, Segmented, Select, Stat } from '../../components/ui';
import { db } from '../../db/db';
import type { ServiceType } from '../../db/types';
import { fmtDate, fmtMoney, fmtRelative, norm, sum, today } from '../../lib/format';
import { useItems, useMap } from '../../lib/hooks';
import { SERVICE_TYPE_COLORS, SERVICE_TYPE_LABELS } from '../../lib/labels';
import { areaPath } from '../../lib/areas';
import { dueBucket } from '../../lib/schedule';
import { effectiveContact } from '../../lib/service';
import { telHref } from '../../components/ContactCard';
import { BUCKET_COLORS } from '../maintenance/TaskDetail';

export default function Services() {
  const nav = useNavigate();
  const services = useLiveQuery(() => db.services.filter((s) => !s.archived).toArray());
  const items = useItems(true) ?? [];
  const itemMap = useMap(items);
  const contacts = useMap(useLiveQuery(() => db.contacts.toArray()));
  const areaMap = useMap(useLiveQuery(() => db.areas.toArray()));
  const firmTasks = (useLiveQuery(() => db.tasks.filter((t) => !t.archived && t.performer === 'firm' && t.status === 'active').toArray()) ?? [])
    .sort((a, b) => (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9') || a.title.localeCompare(b.title, 'cs'));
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
    .filter((s, i, arr) => !s.itemId || arr.findIndex((x) => x.itemId === s.itemId) === i)
    // zařízení s naplánovaným servisním úkolem už je v „Plánovaném servisu“
    .filter((s) => !s.itemId || !firmTasks.some((t) => t.itemId === s.itemId));
  const year = today().slice(0, 4);
  const yearCost = sum((services ?? []).filter((s) => s.date.startsWith(year)).map((s) => s.cost));

  return (
    <Page>
      <PageHeader title="Servis" subtitle="Servisní zásahy, revize, prohlídky a opravy"
        actions={<>
          <button className="btn-secondary h-9 text-[14px]" onClick={() => nav('/servis/firmy')}><Building2 size={16} /> <span className="hidden sm:inline">Kontakty</span></button>
          <button className="btn-primary hidden md:inline-flex" onClick={() => nav('/servis/novy')}><Plus size={18} /> Nový zásah</button>
        </>} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
        <Stat label="Zásahů celkem" value={(services ?? []).length} />
        <Stat label={`Náklady ${year}`} value={fmtMoney(yearCost)} />
        <Stat label="Mimořádné opravy" value={(services ?? []).filter((s) => s.type === 'repair').length} color="#ff3b30" />
        <Stat label="Plánovaný servis" value={firmTasks.length + upcoming.length} color="#007aff" />
      </div>

      {firmTasks.length > 0 && (
        <Section title="Plánovaný servis" action={<span className="text-[12px] text-ios-gray">z údržby – provádí firma</span>}>
          <List>
            {firmTasks.map((t) => {
              const item = t.itemId ? itemMap.get(t.itemId) : undefined;
              const c = effectiveContact(t, item, areaMap, contacts)?.contact;
              return (
                <div key={t.id} className="row-link" onClick={() => nav(`/udrzba/${t.id}`)}>
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: '#5856d6' }}><CalendarClock size={16} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] truncate">{t.title}</div>
                    <div className="text-[13px] text-ios-gray truncate">{[c?.name ?? 'firma neurčena', item?.name ?? areaPath(t.areaId, areaMap)].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="text-[13px] font-medium shrink-0" style={{ color: BUCKET_COLORS[dueBucket(t)] }}>{fmtRelative(t.nextDue)}</div>
                  {c?.phone && <a className="btn-icon w-9 h-9 text-ios-green shrink-0" href={telHref(c.phone)} aria-label={`Zavolat ${c.name}`} onClick={(e) => e.stopPropagation()}><Phone size={18} /></a>}
                </div>
              );
            })}
          </List>
        </Section>
      )}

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
