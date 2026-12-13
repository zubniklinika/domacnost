import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CalendarClock, ChevronRight, Clock, HardDriveDownload, Sparkles, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Empty, IconBadge, List, Page, PageHeader, Row, Section, Stat, useUI } from '../components/ui';
import { db } from '../db/db';
import { seedHouseDevices } from '../db/seed';
import type { MaintenanceTask } from '../db/types';
import { diffDays, fmtDate, fmtMoney, fmtRelative, today, addDays } from '../lib/format';
import { roomDescendants, useCategories, useItems, useMap, useRooms, useSetting } from '../lib/hooks';
import { totals } from '../lib/inventory';
import { dueBucket } from '../lib/schedule';
import { CompleteTaskSheet } from './maintenance/CompleteTaskSheet';
import { TaskRow } from './maintenance/TaskRow';

export default function Dashboard() {
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const items = useItems();
  const rooms = useRooms() ?? [];
  const cats = useCategories() ?? [];
  const roomMap = useMap(rooms);
  const itemMap = useMap(useItems(true));
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.archived && t.status === 'active').toArray()) ?? [];
  const services = useLiveQuery(() => db.services.filter((s) => !s.archived && !!s.nextServiceDate).toArray()) ?? [];
  const activity = useLiveQuery(() => db.activity.orderBy('at').reverse().limit(8).toArray()) ?? [];
  const houseSeeded = useSetting<string>('houseSeeded');
  const lastBackup = useSetting<string>('lastBackupAt');
  const [completing, setCompleting] = useState<MaintenanceTask | null>(null);

  const t = totals(items ?? []);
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

  const catCounts = cats.filter((c) => !c.parentId).map((c) => ({ c, n: (items ?? []).filter((i) => i.categoryId === c.id).length })).filter((x) => x.n > 0).sort((a, c) => c.n - a.n);
  const roomValues = rooms.filter((r) => !r.parentId).map((r) => {
    const ids = roomDescendants(r.id, rooms);
    const list = (items ?? []).filter((i) => i.roomId && ids.has(i.roomId));
    return { r, ...totals(list) };
  }).filter((x) => x.count > 0).sort((a, c) => c.market - a.market || c.count - a.count);
  const maxRoom = Math.max(1, ...roomValues.map((x) => x.market));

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
        <Stat label="Evidované položky" value={t.count} onClick={() => nav('/inventar')} />
        <Stat label="Pořizovací hodnota" value={fmtMoney(t.purchase)} onClick={() => nav('/statistiky')} />
        <Stat label="Aktuální hodnota" value={fmtMoney(t.market)} hint={t.replacement ? `Reprodukční ${fmtMoney(t.replacement)}` : undefined} onClick={() => nav('/statistiky')} />
        <Stat label="Údržba po termínu" value={b.overdue.length} color={b.overdue.length ? '#ff3b30' : undefined} hint={`${b.today.length} dnes · ${b.week.length} tento týden`} onClick={() => nav('/udrzba')} />
      </div>

      {backupAge !== null && backupAge > 30 || (lastBackup === undefined && (items?.length ?? 0) > 0) ? (
        <button onClick={() => nav('/nastaveni')} className="card-pad mt-3 w-full flex items-center gap-3 text-left border border-ios-orange/30">
          <HardDriveDownload size={20} className="text-ios-orange shrink-0" />
          <div className="flex-1 text-[14px]">{lastBackup ? `Poslední záloha před ${backupAge} dny.` : 'Zatím jste nevytvořili zálohu.'} Data jsou uložena pouze v tomto zařízení – zálohujte je pravidelně.</div>
          <ChevronRight size={18} className="text-ios-gray3" />
        </button>
      ) : null}

      <div className="grid lg:grid-cols-2 gap-x-4">
        <div>
          {b.overdue.length > 0 && (
            <Section title={<span className="text-ios-red inline-flex items-center gap-1"><AlertTriangle size={13} /> Údržba po termínu</span>}>
              <List>{b.overdue.slice(0, 5).map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} onComplete={setCompleting} />)}</List>
            </Section>
          )}
          <Section title="Dnes" action={<button className="btn-plain h-7 text-[13px]" onClick={() => nav('/udrzba')}>Vše</button>}>
            {b.today.length ? <List>{b.today.map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} onComplete={setCompleting} />)}</List>
              : <div className="card-pad text-[14px] text-ios-gray flex items-center gap-2"><Sparkles size={16} className="text-ios-green" /> Na dnes není nic naplánováno.</div>}
          </Section>
          {b.week.length > 0 && (
            <Section title="Tento týden">
              <List>{b.week.slice(0, 6).map((x) => <TaskRow key={x.id} task={x} items={itemMap} rooms={roomMap} onComplete={setCompleting} />)}</List>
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

        <div>
          <Section title="Hodnota podle místností" action={<button className="btn-plain h-7 text-[13px]" onClick={() => nav('/inventar?podle=rooms')}>Inventář</button>}>
            {roomValues.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Zatím žádné položky v místnostech.</div> : (
              <div className="card divide-ios overflow-hidden">
                {roomValues.slice(0, 6).map(({ r, market, count }) => (
                  <button key={r.id} className="row-link w-full text-left" onClick={() => nav(`/mistnosti/${r.id}`)}>
                    <IconBadge icon={r.icon} color={r.color} size={28} />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-[14px]"><span className="truncate">{r.name}</span><span className="text-ios-gray shrink-0 ml-2">{market ? fmtMoney(market) : `${count} ks`}</span></div>
                      <div className="h-1.5 rounded-full bg-ios-gray6 mt-1.5 overflow-hidden"><div className="h-full rounded-full bg-ios-blue" style={{ width: `${(market / maxRoom) * 100}%` }} /></div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Section>
          <Section title="Položky podle kategorií">
            {catCounts.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Žádné položky.</div> : (
              <div className="card-pad flex flex-wrap gap-2">
                {catCounts.slice(0, 10).map(({ c, n }) => (
                  <button key={c.id} onClick={() => nav(`/inventar?kategorie=${c.id}`)} className="chip h-8 bg-ios-gray6 hover:bg-ios-gray5">
                    <span className="w-2 h-2 rounded-full" style={{ background: c.color }} /> {c.name} <span className="text-ios-gray">{n}</span>
                  </button>
                ))}
              </div>
            )}
          </Section>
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
