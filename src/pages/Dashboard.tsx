import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CalendarClock, ChevronRight, Clock, HardDriveDownload, Sparkles, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Empty, List, Page, PageHeader, Row, Section, Stat, useUI } from '../components/ui';
import { db } from '../db/db';
import { seedHouseDevices } from '../db/seed';
import type { MaintenanceTask } from '../db/types';
import { diffDays, fmtDate, fmtRelative, today, addDays } from '../lib/format';
import { useItems, useMap, useRooms, useSetting } from '../lib/hooks';
import { dueBucket } from '../lib/schedule';
import { CompleteTaskSheet } from './maintenance/CompleteTaskSheet';
import { TaskRow } from './maintenance/TaskRow';
import { SeasonCards } from './maintenance/Seasons';

export default function Dashboard() {
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const items = useItems();
  const rooms = useRooms() ?? [];
  const roomMap = useMap(rooms);
  const areaMap = useMap(useLiveQuery(() => db.areas.toArray()));
  const itemMap = useMap(useItems(true));
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.archived && t.status === 'active').toArray()) ?? [];
  const services = useLiveQuery(() => db.services.filter((s) => !s.archived && !!s.nextServiceDate).toArray()) ?? [];
  const activity = useLiveQuery(() => db.activity.orderBy('at').reverse().limit(8).toArray()) ?? [];
  const houseSeeded = useSetting<string>('houseSeeded');
  const lastBackup = useSetting<string>('lastBackupAt');
  const [completing, setCompleting] = useState<MaintenanceTask | null>(null);

  const b = useMemo(() => {
    const g = { overdue: [] as MaintenanceTask[], today: [] as MaintenanceTask[], week: [] as MaintenanceTask[] };
    for (const x of tasks) { const k = dueBucket(x); if (k === 'overdue' || k === 'today' || k === 'week') g[k].push(x); }
    Object.values(g).forEach((l) => l.sort((a, c) => (a.nextDue ?? '').localeCompare(c.nextDue ?? '')));
    return g;
  }, [tasks]);

  const in45 = addDays(today(), 45);
  const upcomingService = services.filter((s) => s.nextServiceDate! >= today() && s.nextServiceDate! <= in45)
    .sort((a, c) => a.nextServiceDate!.localeCompare(c.nextServiceDate!))
    .filter((s, i, arr) => !s.itemId || arr.findIndex((x) => x.itemId === s.itemId) === i);

  const backupAge = lastBackup ? diffDays(today(), lastBackup.slice(0, 10)) : null;
  const greeting = (() => { const h = new Date().getHours(); return h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer'; })();

  const seed = async () => {
    if (!(await confirm({ title: 'Předvyplnit zařízení domu?', message: 'Vytvoří se výchozí záznamy (tepelná čerpadla, rekuperace Lossnay, bazén, vířivka, sauna, zahrada, pergola…) a návrh plánu údržby bez termínů. Ceny, výrobní čísla a data nákupu se nevyplňují. Vše lze upravit nebo smazat.', confirmLabel: 'Předvyplnit' }))) return;
    const r = await seedHouseDevices();
    toast(`Přidáno ${r.items} položek a ${r.tasks} úkolů`);
  };

  return (
    <Page>
      <PageHeader title="Přehled domu" subtitle={`${greeting} · ${new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}`} />

      {items && items.length === 0 && !houseSeeded && (
        <div className="card-pad mt-3 flex flex-col sm:flex-row sm:items-center gap-3 border border-ios-blue/20">
          <div className="w-10 h-10 rounded-full bg-ios-blue/10 text-ios-blue flex items-center justify-center shrink-0"><Wand2 size={20} /></div>
          <div className="flex-1">
            <div className="font-semibold">Začněte předvyplněnou strukturou domu</div>
            <div className="text-[14px] text-ios-gray">Technologie, bazén a wellness, zahrada a exteriér – bez smyšlených cen a dat.</div>
          </div>
          <button className="btn-primary" onClick={seed}>Předvyplnit</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
        <Stat label="Údržba po termínu" value={b.overdue.length} color={b.overdue.length ? '#ff3b30' : undefined} onClick={() => nav('/udrzba')} />
        <Stat label="Dnes" value={b.today.length} onClick={() => nav('/udrzba')} />
        <Stat label="Tento týden" value={b.week.length} onClick={() => nav('/udrzba')} />
        <Stat label="Servis do 45 dní" value={upcomingService.length} onClick={() => nav('/servis')} />
      </div>

      <SeasonCards tasks={tasks} onlyActive />

      {backupAge !== null && backupAge > 30 || (lastBackup === undefined && (items?.length ?? 0) > 0) ? (
        <button onClick={() => nav('/nastaveni')} className="card-pad mt-3 w-full flex items-center gap-3 text-left border border-ios-orange/30">
          <HardDriveDownload size={20} className="text-ios-orange shrink-0" />
          <div className="flex-1 text-[14px]">{lastBackup ? `Poslední záloha před ${backupAge} dny.` : 'Zatím jste nevytvořili zálohu.'} Data jsou uložena pouze v tomto zařízení – zálohujte je pravidelně.</div>
          <ChevronRight size={18} className="text-ios-gray3" />
        </button>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4">
        <div className="min-w-0">
          {b.overdue.length > 0 && (
            <Section title={<span className="text-ios-red inline-flex items-center gap-1"><AlertTriangle size={13} /> Údržba po termínu</span>}>
              <List>{b.overdue.slice(0, 5).map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} areas={areaMap} onComplete={setCompleting} />)}</List>
            </Section>
          )}
          <Section title="Dnes" action={<button className="btn-plain h-7 text-[13px]" onClick={() => nav('/udrzba')}>Vše</button>}>
            {b.today.length ? <List>{b.today.map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} areas={areaMap} onComplete={setCompleting} />)}</List>
              : <div className="card-pad text-[14px] text-ios-gray flex items-center gap-2"><Sparkles size={16} className="text-ios-green" /> Na dnes není nic naplánováno.</div>}
          </Section>
          {b.week.length > 0 && (
            <Section title="Tento týden">
              <List>{b.week.slice(0, 6).map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} areas={areaMap} onComplete={setCompleting} />)}</List>
            </Section>
          )}
          {upcomingService.length > 0 && (
            <Section title="Blížící se servisní prohlídky">
              <List>{upcomingService.slice(0, 5).map((s) => (
                <Row key={s.id} icon={<CalendarClock size={16} />} iconColor="#007aff" title={s.itemId ? itemMap.get(s.itemId)?.name ?? 'Servis' : 'Servis'} right={fmtRelative(s.nextServiceDate)} onClick={() => nav(`/servis/${s.id}`)} />
              ))}</List>
            </Section>
          )}
        </div>

        <div className="min-w-0">
          <Section title="Poslední aktivity">
            {activity.length === 0 ? <Empty title="Zatím žádná aktivita" /> : (
              <List>{activity.map((a) => (
                <div key={a.id} className="row py-2.5">
                  <Clock size={15} className="text-ios-gray2 shrink-0" />
                  <div className="flex-1 min-w-0 text-[14px] truncate">{a.text}</div>
                  <div className="text-[12px] text-ios-gray shrink-0">{fmtDate(a.at.slice(0, 10))}</div>
                </div>
              ))}</List>
            )}
          </Section>
        </div>
      </div>
      <CompleteTaskSheet task={completing} onClose={() => setCompleting(null)} />
    </Page>
  );
}
