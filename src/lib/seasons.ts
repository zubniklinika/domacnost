// Sezónní checklisty – zazimování a jarní zprovoznění (stejně jako v aplikaci RODINA).
import { db } from '../db/db';
import type { MaintenanceTask, SeasonKey } from '../db/types';
import { addDays, norm, today as todayStr } from './format';

export const SEASONS: { key: SeasonKey; name: string; short: string; from: string; to: string; color: string; icon: string }[] = [
  { key: 'winter', name: 'Zazimování', short: 'září – prosinec', from: '09-01', to: '12-31', color: '#0ea5e9', icon: 'snowflake' },
  { key: 'spring', name: 'Jarní zprovoznění', short: 'březen – květen', from: '03-01', to: '05-31', color: '#16a34a', icon: 'sprout' },
];

export const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];

export const seasonText = (a?: number | null, b?: number | null) => (a && b ? `${MONTHS[a - 1]} – ${MONTHS[b - 1]}` : '');

/** Okno sezóny v aktuálním (nebo příštím) roce; `active` = 3 týdny před začátkem až do konce. */
export function seasonWindow(key: SeasonKey, today = todayStr()) {
  const se = SEASONS.find((s) => s.key === key)!;
  const y = Number(today.slice(0, 4));
  let start = `${y}-${se.from}`, end = `${y}-${se.to}`;
  if (today > end) { start = `${y + 1}-${se.from}`; end = `${y + 1}-${se.to}`; }
  return { ...se, start, end, active: today >= addDays(start, -21) && today <= end, running: today >= start && today <= end };
}

/** Úkol je pro letošní sezónu hotový, když je dokončený nebo jeho další termín je až po konci okna. */
export const doneForSeason = (t: Pick<MaintenanceTask, 'nextDue' | 'status'>, end: string) =>
  t.status === 'done' || (!!t.nextDue && t.nextDue > end);

export function checklistTasks(tasks: MaintenanceTask[], key: SeasonKey) {
  return tasks.filter((t) => !t.archived && t.status !== 'paused' && t.checklists?.includes(key));
}

const WINTER_RE = /zazim|na zimu|zimni (udrz|pripr)|vypust\w* (vod|bazen|virivk|zavlah|potrub|okruh)|vypousteni (vod|bazen|zavlah)|zakryt\w* bazen|zakryti bazen|odpoj\w* hadic|uzavr\w* venkovni vod|uklid\w* zahradni nabyt|zavlah\w* (vypust|profouk)|profouk/;
const SPRING_RE = /odzim|jarni|na jaro|zprovozn|napust\w* bazen|napousteni bazen|odkryt\w* bazen|vertikut|aerac|spust\w* zavlah|zavlah\w* spust|otevr\w* venkovni vod|zapoj\w* hadic|vynes\w* zahradni nabyt/;

/** Návrh zařazení do sezónních checklistů podle názvu úkolu. */
export function suggestChecklists(t: Pick<MaintenanceTask, 'title' | 'description'>): SeasonKey[] {
  const n = norm(`${t.title} ${t.description ?? ''}`);
  const out: SeasonKey[] = [];
  if (WINTER_RE.test(n)) out.push('winter');
  if (SPRING_RE.test(n)) out.push('spring');
  return out;
}

const NOTE_CHECK: Record<string, SeasonKey> = { zazimovani: 'winter', 'jarni zprovozneni': 'spring' };

/** Údaje převzaté z RODINY jen jako text v poznámce (starší import) → skutečná pole. */
export function parseSeasonNotes(notes?: string) {
  const r: { checklists?: SeasonKey[]; seasonFrom?: number; seasonTo?: number; fixedDates?: string[] } = {};
  if (!notes) return r;
  for (const line of notes.split('\n')) {
    const l = line.trim();
    let m = /^Sezónní checklist:\s*(.+)$/.exec(l);
    if (m) r.checklists = m[1].split(',').map((x) => NOTE_CHECK[norm(x.trim())]).filter(Boolean);
    m = /^Sezóna:\s*(\S+)\s*–\s*(\S+)$/.exec(l);
    if (m) {
      const a = MONTHS.indexOf(m[1].toLowerCase()) + 1, b = MONTHS.indexOf(m[2].toLowerCase()) + 1;
      if (a && b) { r.seasonFrom = a; r.seasonTo = b; }
    }
    m = /^Pevné termíny v roce:\s*(.+)$/.exec(l);
    if (m) {
      const ds = m[1].split(',').map((x) => /(\d{1,2})\.\s*(\d{1,2})\./.exec(x.trim())).filter(Boolean)
        .map((x) => `${x![2].padStart(2, '0')}-${x![1].padStart(2, '0')}`);
      if (ds.length) r.fixedDates = ds;
    }
  }
  return r;
}

/** Doplní sezónní údaje jen do prázdných polí (z poznámky importu, jinak návrh podle názvu). Nic nepřepisuje. */
export async function initSeasons(): Promise<void> {
  await db.transaction('rw', db.tasks, async () => {
    for (const t of await db.tasks.toArray()) {
      const p = parseSeasonNotes(t.notes);
      const upd: Partial<MaintenanceTask> = {};
      if (t.checklists === undefined) {
        if (p.checklists) { upd.checklists = p.checklists; upd.checklistAuto = false; }
        else { upd.checklists = suggestChecklists(t); upd.checklistAuto = true; }
      }
      if (t.seasonFrom === undefined) { upd.seasonFrom = p.seasonFrom ?? null; upd.seasonTo = p.seasonTo ?? null; }
      if (t.fixedDates === undefined) upd.fixedDates = p.fixedDates ?? [];
      if (Object.keys(upd).length) await db.tasks.update(t.id, upd);
    }
  });
}
