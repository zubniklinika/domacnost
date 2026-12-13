import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, ClipboardList, Filter, FolderTree, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Fab } from '../../components/Layout';
import { Empty, Field, List, Page, PageHeader, SearchInput, Section, Segmented, Select, Sheet } from '../../components/ui';
import { db } from '../../db/db';
import type { MaintenanceTask } from '../../db/types';
import { fmtDate, fmtMoney, norm } from '../../lib/format';
import { roomPath, useCategories, useItems, useMap, useRooms } from '../../lib/hooks';
import { dueBucket, type DueBucket } from '../../lib/schedule';
import { CompleteTaskSheet } from './CompleteTaskSheet';
import { TaskRow } from './TaskRow';
import { AreaGroups } from './AreaGroups';
import { SeasonCards } from './Seasons';
import { areaPath, areaTree } from '../../lib/areas';

const GROUPS: { key: DueBucket; label: string }[] = [
  { key: 'overdue', label: 'Po termínu' },
  { key: 'today', label: 'Dnes' },
  { key: 'week', label: 'Tento týden' },
  { key: 'month', label: 'Tento měsíc' },
  { key: 'later', label: 'Nadcházející' },
  { key: 'nodate', label: 'Bez termínu – nastavte datum' },
  { key: 'paused', label: 'Pozastavené' },
  { key: 'done', label: 'Dokončené jednorázové' },
];

export default function Maintenance() {
  const nav = useNavigate();
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.archived).toArray());
  const logs = useLiveQuery(() => db.taskLogs.orderBy('date').reverse().limit(300).toArray()) ?? [];
  const items = useItems(true) ?? [];
  const itemMap = useMap(items);
  const rooms = useRooms(); const roomMap = useMap(rooms);
  const cats = useCategories() ?? [];
  const areas = useLiveQuery(() => db.areas.toArray()) ?? [];
  const areaMap = useMap(areas);
  const contactMap = useMap(useLiveQuery(() => db.contacts.toArray()));
  const [view, setView] = useState<'areas' | 'due'>(() => (localStorage.getItem('udrzba.view') as 'areas' | 'due') || 'areas');
  const [fArea, setFArea] = useState('');
  const [tab, setTab] = useState<'plan' | 'done'>('plan');
  const [q, setQ] = useState('');
  const [fCat, setFCat] = useState(''); const [fItem, setFItem] = useState(''); const [fRoom, setFRoom] = useState(''); const [fPerson, setFPerson] = useState('');
  const [filters, setFilters] = useState(false);
  const [completing, setCompleting] = useState<MaintenanceTask | null>(null);
  const taskMap = useMap(tasks);

  const people = useMemo(() => [...new Set([...(tasks ?? []).map((t) => t.assignee), ...logs.map((l) => l.person)].filter(Boolean) as string[])].sort(), [tasks, logs]);

  const filtered = useMemo(() => (tasks ?? []).filter((t) =>
    (!fArea || t.areaId === fArea || (!!t.areaId && areaMap.get(t.areaId)?.parentId === fArea)) && (!fCat || t.categoryId === fCat) && (!fItem || t.itemId === fItem) && (!fRoom || t.roomId === fRoom) && (!fPerson || t.assignee === fPerson) &&
    (!q || norm([t.title, t.description, t.area, areaPath(t.areaId, areaMap), t.itemId && itemMap.get(t.itemId)?.name, t.assignee].join(' ')).includes(norm(q))),
  ), [tasks, fArea, fCat, fItem, fRoom, fPerson, q, itemMap, areaMap]);

  const grouped = useMemo(() => {
    const g = new Map<DueBucket, MaintenanceTask[]>();
    for (const t of filtered) { const b = dueBucket(t); g.set(b, [...(g.get(b) ?? []), t]); }
    for (const [, l] of g) l.sort((a, b) => (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9') || a.title.localeCompare(b.title, 'cs'));
    return g;
  }, [filtered]);

  const filteredLogs = logs.filter((l) => { const t = taskMap.get(l.taskId); return !t || filtered.includes(t) || (!fArea && !fCat && !fItem && !fRoom && !fPerson && !q); })
    .filter((l) => !fPerson || l.person === fPerson);
  const nActive = [fArea, fCat, fItem, fRoom, fPerson].filter(Boolean).length;

  return (
    <Page>
      <PageHeader title="Údržba" subtitle={tasks ? `${(grouped.get('overdue') ?? []).length} po termínu · ${(grouped.get('today') ?? []).length} dnes · ${(grouped.get('week') ?? []).length} tento týden` : undefined}
        actions={<>
          <button className="btn-icon" title="Upravit oblasti" aria-label="Upravit oblasti" onClick={() => nav('/udrzba/oblasti')}><FolderTree size={20} /></button>
          <button className="btn-primary hidden md:inline-flex" onClick={() => nav('/udrzba/novy')}><Plus size={18} /> Nový úkol</button>
        </>} />
      <div className="space-y-2.5 mt-2">
        <SearchInput value={q} onChange={setQ} placeholder="Hledat úkol, zařízení, osobu…" />
        <div className="flex items-center gap-2">
          <Segmented value={tab} onChange={setTab} options={[{ value: 'plan', label: 'Plán' }, { value: 'done', label: 'Hotové' }]} />
          {tab === 'plan' && <Segmented value={view} onChange={(v) => { setView(v); localStorage.setItem('udrzba.view', v); }} options={[{ value: 'areas', label: 'Oblasti' }, { value: 'due', label: 'Termíny' }]} />}
          <button className="btn-secondary h-8 px-3 text-[13px] ml-auto" onClick={() => setFilters(true)}><Filter size={15} /> Filtr{nActive ? ` (${nActive})` : ''}</button>
        </div>
      </div>

      {tab === 'plan' && !q && !nActive && <SeasonCards tasks={tasks ?? []} />}
      {tab === 'plan' ? (
        tasks && tasks.length === 0 ? (
          <div className="mt-6"><Empty icon={<ClipboardList size={24} />} title="Žádné úkoly údržby" text="Vytvořte plán údržby pro zařízení a oblasti domu." action={<button className="btn-primary" onClick={() => nav('/udrzba/novy')}>Nový úkol</button>} /></div>
        ) : view === 'areas' ? (
          <AreaGroups tasks={filtered} areas={areas} items={itemMap} rooms={roomMap} contacts={contactMap} onComplete={setCompleting} expandAll={!!q || nActive > 0} />
        ) : (
          GROUPS.filter((g) => grouped.get(g.key)?.length).map((g) => (
            <Section key={g.key} title={<span style={{ color: g.key === 'overdue' ? '#ff3b30' : undefined }}>{g.label} ({grouped.get(g.key)!.length})</span>}>
              <List>{grouped.get(g.key)!.map((t) => <TaskRow key={t.id} task={t} items={itemMap} rooms={roomMap} areas={areaMap} onComplete={setCompleting} />)}</List>
            </Section>
          ))
        )
      ) : (
        <Section title={`Historie provedení (${filteredLogs.length})`}>
          {filteredLogs.length === 0 ? <Empty title="Zatím nic dokončeno" /> : (
            <List>
              {filteredLogs.map((l) => {
                const t = taskMap.get(l.taskId);
                return (
                  <div key={l.id} className="row-link" onClick={() => t && nav(`/udrzba/${t.id}`)}>
                    <CheckCircle2 size={20} className="text-ios-green shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] truncate">{l.activity}</div>
                      <div className="text-[12px] text-ios-gray truncate">{[fmtDate(l.date), t?.itemId && itemMap.get(t.itemId)?.name, l.person].filter(Boolean).join(' · ')}</div>
                    </div>
                    <div className="text-[14px]">{l.cost != null ? fmtMoney(l.cost) : ''}</div>
                  </div>
                );
              })}
            </List>
          )}
        </Section>
      )}

      <Fab onClick={() => nav('/udrzba/novy')}><Plus size={26} /></Fab>
      <CompleteTaskSheet task={completing} onClose={() => setCompleting(null)} people={people} />
      <Sheet open={filters} onClose={() => setFilters(false)} title="Filtr údržby"
        footer={<><button className="btn-secondary mr-auto" onClick={() => { setFArea(''); setFCat(''); setFItem(''); setFRoom(''); setFPerson(''); }}>Zrušit filtry</button><button className="btn-primary" onClick={() => setFilters(false)}>Hotovo</button></>}>
        <div className="space-y-3">
          <Field label="Oblast"><Select value={fArea} onChange={setFArea}><option value="">Všechny</option>{areaTree(areas).flatMap(({ area, children }) => [
            <option key={area.id} value={area.id}>{area.name}</option>,
            ...children.map((c) => <option key={c.id} value={c.id}>   › {c.name}</option>),
          ])}</Select></Field>
          <Field label="Kategorie"><Select value={fCat} onChange={setFCat}><option value="">Všechny</option>{cats.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Zařízení"><Select value={fItem} onChange={setFItem}><option value="">Všechna</option>{items.filter((i) => (tasks ?? []).some((t) => t.itemId === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
          <Field label="Místnost"><Select value={fRoom} onChange={setFRoom}><option value="">Všechny</option>{(rooms ?? []).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}</Select></Field>
          <Field label="Odpovědná osoba"><Select value={fPerson} onChange={setFPerson}><option value="">Kdokoli</option>{people.map((p) => <option key={p} value={p}>{p}</option>)}</Select></Field>
        </div>
      </Sheet>
    </Page>
  );
}
