import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Clock, HardDriveDownload, Phone, Sparkles, Wand2 } from 'lucide-react';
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
import { effectiveContact } from '../lib/service';
import { telHref } from '../components/ContactCard';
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

  const contactMap = useMap(useLiveQuery(() => db.contacts.toArray()));
  const taskMap = useMap(useLiveQuery(() => db.tasks.toArray()));
  const recentLogs = useLiveQuery(() => db.taskLogs.orderBy('date').reverse().limit(6).toArray()) ?? [];
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const in30 = addDays(today(), 30);
  const b = useMemo(() => {
    const g = { overdue: [] as MaintenanceTask[], today: [] as MaintenanceTask[], week: [] as MaintenanceTask[], soon: [] as MaintenanceTask[], nodate: [] as MaintenanceTask[] };
    for (const x of tasks) {
      const k = dueBucket(x);
      if (k === 'overdue' || k === 'today' || k === 'week' || k === 'nodate') g[k].push(x);
      else if (x.nextDue && x.nextDue <= in30) g.soon.push(x);
    }
    Object.values(g).forEach((l) => l.sort((a, c) => (a.nextDue ?? '').localeCompare(c.nextDue ?? '') || a.title.localeCompare(c.title, 'cs')));
    return g;
  }, [tasks, in30]);

  const in45 = addDays(today(), 45);
  const firmSoon = tasks.filter((t) => t.performer === 'firm' && t.nextDue && t.nextDue <= in45).sort((a, c) => a.nextDue!.localeCompare(c.nextDue!));
  const upcomingService = services.filter((s) => s.nextServiceDate! >= today() && s.nextServiceDate! <= in45)
    .sort((a, c) => a.nextServiceDate!.localeCompare(c.nextServiceDate!))
    .filter((s, i, arr) => !s.itemId || arr.findIndex((x) => x.itemId === s.itemId) === i);

  const backupAge = lastBackup ? diffDays(today(), lastBackup.slice(0, 10)) : null;
  const greeting = (() => { const h = new Date().getHours(); return h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer'; })();

  const go = (id: string) => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else nav('/udrzba'); };
  const rows = (key: string, l: MaintenanceTask[], max = 6) => (
    <>
      <List>{(showAll[key] ? l : l.slice(0, max)).map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} areas={areaMap} onComplete={setCompleting} />)}</List>
      {l.length > max && (
        <button className="btn-plain h-8 text-[13px] mt-1" onClick={() => setShowAll((p) => ({ ...p, [key]: !p[key] }))}>
          <ChevronDown size={15} className={showAll[key] ? 'rotate-180' : ''} /> {showAll[key] ? 'Méně' : `Zobrazit všech ${l.length}`}
        </button>
      )}
    </>
  );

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
        <Stat label="Nesplněno" value={b.overdue.length} color={b.overdue.length ? '#ff3b30' : undefined} onClick={() => go('sec-overdue')} />
        <Stat label="Dnes a tento týden" value={b.today.length + b.week.length} color={b.today.length ? '#ff9500' : undefined} onClick={() => go('sec-week')} />
        <Stat label="Do 30 dní" value={b.soon.length} onClick={() => go('sec-soon')} />
        <Stat label="Servis do 45 dní" value={firmSoon.length + upcomingService.length} color="#5856d6" onClick={() => go('sec-servis')} />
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
          <div id="sec-overdue" className="scroll-mt-4" />
          {b.overdue.length > 0 && (
            <Section title={<span className="text-ios-red inline-flex items-center gap-1"><AlertTriangle size={13} /> Nesplněno – po termínu ({b.overdue.length})</span>}>
              {rows('overdue', b.overdue, 8)}
            </Section>
          )}
          <Section title={`Dnes${b.today.length ? ` (${b.today.length})` : ''}`} action={<button className="btn-plain h-7 text-[13px]" onClick={() => nav('/udrzba')}>Vše</button>}>
            {b.today.length ? rows('today', b.today)
              : <div className="card-pad text-[14px] text-ios-gray flex items-center gap-2"><Sparkles size={16} className="text-ios-green shrink-0" /> Na dnes není nic naplánováno.</div>}
          </Section>
          <div id="sec-week" className="scroll-mt-4" />
          {b.week.length > 0 && <Section title={`Tento týden (${b.week.length})`}>{rows('week', b.week)}</Section>}
          <div id="sec-soon" className="scroll-mt-4" />
          {b.soon.length > 0 && <Section title={`Do 30 dní (${b.soon.length})`}>{rows('soon', b.soon, 5)}</Section>}
          {b.nodate.length > 0 && (
            <Section title={`Bez termínu (${b.nodate.length})`} action={<span className="text-[12px] text-ios-gray">doplňte datum</span>}>
              {rows('nodate', b.nodate, 3)}
            </Section>
          )}
        </div>

        <div className="min-w-0">
          <div id="sec-servis" className="scroll-mt-4" />
          {(firmSoon.length > 0 || upcomingService.length > 0) && (
            <Section title="Plánovaný servis do 45 dní" action={<button className="btn-plain h-7 text-[13px]" onClick={() => nav('/servis')}>Servis</button>}>
              <List>
                {firmSoon.map((t) => {
                  const c = effectiveContact(t, t.itemId ? itemMap.get(t.itemId) : undefined, areaMap, contactMap)?.contact;
                  return (
                    <div key={t.id} className="row-link" onClick={() => nav(`/udrzba/${t.id}`)}>
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: '#5856d6' }}><CalendarClock size={16} /></div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[15px] truncate">{t.title}</div>
                        <div className="text-[13px] text-ios-gray truncate">{c?.name ?? 'firma neurčena'}</div>
                      </div>
                      <div className={`text-[13px] font-medium shrink-0 ${dueBucket(t) === 'overdue' ? 'text-ios-red' : 'text-ios-gray'}`}>{fmtRelative(t.nextDue)}</div>
                      {c?.phone && <a className="btn-icon w-9 h-9 text-ios-green shrink-0" href={telHref(c.phone)} aria-label={`Zavolat ${c.name}`} onClick={(e) => e.stopPropagation()}><Phone size={18} /></a>}
                    </div>
                  );
                })}
                {upcomingService.filter((s) => !s.itemId || !firmSoon.some((t) => t.itemId === s.itemId)).slice(0, 5).map((s) => (
                  <Row key={s.id} icon={<CalendarClock size={16} />} iconColor="#007aff" title={s.itemId ? itemMap.get(s.itemId)?.name ?? 'Servis' : 'Servis'} subtitle="doporučený servis" right={fmtRelative(s.nextServiceDate)} onClick={() => nav(`/servis/${s.id}`)} />
                ))}
              </List>
            </Section>
          )}

          {recentLogs.length > 0 && (
            <Section title="Nedávno splněno">
              <List>{recentLogs.map((l) => (
                <div key={l.id} className="row-link py-2.5" onClick={() => nav(`/udrzba/${l.taskId}`)}>
                  <CheckCircle2 size={18} className="text-ios-green shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] truncate">{taskMap.get(l.taskId)?.title ?? l.activity}</div>
                    {l.person && <div className="text-[12px] text-ios-gray truncate">{l.person}</div>}
                  </div>
                  <div className="text-[12px] text-ios-gray shrink-0">{fmtDate(l.date)}</div>
                </div>
              ))}</List>
            </Section>
          )}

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
