import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, ChevronRight, Snowflake, Sprout } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Empty, List, Page, PageHeader, Section } from '../../components/ui';
import { db } from '../../db/db';
import type { MaintenanceTask, SeasonKey } from '../../db/types';
import { areaPath, topArea } from '../../lib/areas';
import { fmtDate } from '../../lib/format';
import { useMap, useItems, useRooms } from '../../lib/hooks';
import { checklistTasks, doneForSeason, SEASONS, seasonWindow } from '../../lib/seasons';
import { CompleteTaskSheet } from './CompleteTaskSheet';
import { TaskRow } from './TaskRow';

export const SeasonIcon = ({ k, size = 18 }: { k: SeasonKey; size?: number }) => (k === 'winter' ? <Snowflake size={size} /> : <Sprout size={size} />);

/** Dvě karty sezónních checklistů s průběhem (Údržba, Přehled). */
export function SeasonCards({ tasks, onlyActive, className }: { tasks: MaintenanceTask[]; onlyActive?: boolean; className?: string }) {
  const nav = useNavigate();
  const cards = SEASONS.map((s) => {
    const w = seasonWindow(s.key);
    const l = checklistTasks(tasks, s.key);
    const done = l.filter((t) => doneForSeason(t, w.end)).length;
    return { w, total: l.length, done };
  }).filter((c) => c.total > 0 && (!onlyActive || (c.w.active && c.done < c.total)));
  if (!cards.length) return null;
  return (
    <div className={`grid grid-cols-1 ${cards.length > 1 ? 'sm:grid-cols-2' : ''} gap-3 ${className ?? 'mt-3'}`}>
      {cards.map(({ w, total, done }) => {
        const left = total - done;
        return (
          <button key={w.key} className="card-pad text-left min-w-0 w-full" onClick={() => nav(`/udrzba/sezona/${w.key}`)}
            style={w.active ? { boxShadow: `inset 0 0 0 1.5px ${w.color}55` } : undefined}>
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0" style={{ background: w.color }}><SeasonIcon k={w.key} /></span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">{onlyActive && left ? `${w.name} ${w.running ? 'právě probíhá' : 'se blíží'}` : w.name}</span>
                <span className="block text-[12px] text-ios-gray truncate">{fmtDate(w.start)} – {fmtDate(w.end)} · {left ? `zbývá ${left}` : 'vše hotovo'}</span>
              </span>
              <span className="text-[15px] font-semibold shrink-0">{done}/{total}</span>
              <ChevronRight size={18} className="text-ios-gray3 shrink-0" />
            </div>
            <div className="h-1.5 rounded-full bg-ios-gray5 mt-3 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${(100 * done) / total}%`, background: w.color }} /></div>
          </button>
        );
      })}
    </div>
  );
}

/** Checklist sezóny: Zbývá / Hotovo, seskupené podle oblastí. */
export default function SeasonChecklist() {
  const { key = '' } = useParams();
  const nav = useNavigate();
  const season = SEASONS.find((s) => s.key === key);
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.archived).toArray()) ?? [];
  const areas = useLiveQuery(() => db.areas.toArray()) ?? [];
  const areaMap = useMap(areas);
  const itemMap = useMap(useItems(true));
  const roomMap = useMap(useRooms());
  const [completing, setCompleting] = useState<MaintenanceTask | null>(null);
  if (!season) return <Page><PageHeader back="/udrzba" title="Sezóna nenalezena" /></Page>;
  const w = seasonWindow(season.key);
  const list = checklistTasks(tasks, season.key);
  const done = list.filter((t) => doneForSeason(t, w.end));
  const todo = list.filter((t) => !doneForSeason(t, w.end));
  const byArea = (l: MaintenanceTask[]) => {
    const g = new Map<string, MaintenanceTask[]>();
    for (const t of l) { const a = topArea(t.areaId, areaMap); const k = a?.name ?? 'Bez oblasti'; g.set(k, [...(g.get(k) ?? []), t]); }
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0], 'cs'));
  };

  return (
    <Page>
      <PageHeader back="/udrzba" title={season.name} subtitle={`${fmtDate(w.start)} – ${fmtDate(w.end)} · ${done.length} z ${list.length} hotovo`} />
      {list.length === 0 ? (
        <div className="mt-6"><Empty icon={<SeasonIcon k={season.key} size={24} />} title="Checklist je prázdný"
          text={`Úkoly přidáte v jejich úpravě zaškrtnutím „${season.name}“.`} action={<button className="btn-primary" onClick={() => nav('/udrzba')}>Do údržby</button>} /></div>
      ) : (
        <>
          <div className="h-2 rounded-full bg-ios-gray5 mt-3 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${(100 * done.length) / list.length}%`, background: season.color }} /></div>
          {todo.length === 0 && <div className="card-pad mt-4 text-ios-green font-medium">Vše hotovo 🎉</div>}
          {byArea(todo).map(([name, l]) => (
            <Section key={name} title={`${name} · zbývá ${l.length}`}>
              <List>{l.sort((a, b) => (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9')).map((t) => <TaskRow key={t.id} task={t} items={itemMap} rooms={roomMap} areas={areaMap} onComplete={setCompleting} />)}</List>
            </Section>
          ))}
          {done.length > 0 && (
            <Section title={`Hotovo (${done.length})`}>
              <List>
                {done.map((t) => (
                  <button key={t.id} className="row-link w-full text-left" onClick={() => nav(`/udrzba/${t.id}`)}>
                    <CheckCircle2 size={20} className="text-ios-green shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] truncate">{t.title}</span>
                      <span className="block text-[12px] text-ios-gray truncate">{[areaPath(t.areaId, areaMap), t.lastDone && `provedeno ${fmtDate(t.lastDone)}`].filter(Boolean).join(' · ')}</span>
                    </span>
                  </button>
                ))}
              </List>
            </Section>
          )}
        </>
      )}
      <CompleteTaskSheet task={completing} onClose={() => setCompleting(null)} />
    </Page>
  );
}
