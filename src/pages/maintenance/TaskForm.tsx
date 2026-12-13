import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ContactSelect } from '../../components/ContactCard';
import { Field, MoneyInput, Page, PageHeader, Section, Segmented, Select, TextArea, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { Frequency, IntervalUnit, MaintenanceTask, TaskStatus } from '../../db/types';
import { fmtDate } from '../../lib/format';
import { roomPath, useCategories, useItems, useMap, useRooms } from '../../lib/hooks';
import { FREQUENCY_LABELS, TASK_STATUS_LABELS, UNIT_LABELS } from '../../lib/labels';
import { saveTask } from '../../lib/repo';
import { areaTree, ensureAreaPath, suggestAreaPath } from '../../lib/areas';
import { nextDueFor } from '../../lib/schedule';
import { suggestPerformer } from '../../lib/service';
import { MONTHS, SEASONS, suggestChecklists } from '../../lib/seasons';
import type { SeasonKey } from '../../db/types';
import { X } from 'lucide-react';

type Form = Omit<MaintenanceTask, 'id' | 'createdAt' | 'updatedAt'>;

export function validateTask(f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.title.trim()) e.title = 'Název je povinný';
  if (f.frequency === 'custom' && (!f.customInterval || f.customInterval < 1)) e.customInterval = 'Zadejte interval (min. 1)';
  if (f.lastDone && f.nextDue && f.nextDue < f.lastDone) e.nextDue = 'Další termín je před posledním provedením';
  return e;
}

export default function TaskForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { toast } = useUI();
  const existing = useLiveQuery(async () => (id ? (await db.tasks.get(id)) ?? null : undefined), [id]);
  const items = useItems() ?? [];
  const rooms = useRooms() ?? [];
  const cats = useCategories() ?? [];
  const roomMap = useMap(rooms);
  const areas = useLiveQuery(() => db.areas.toArray()) ?? [];
  const people = useLiveQuery(async () => [...new Set([...(await db.tasks.toArray()).map((t) => t.assignee), ...(await db.taskLogs.toArray()).map((l) => l.person)].filter(Boolean) as string[])]) ?? [];
  const [f, setF] = useState<Form>({ frequency: 'yearly', status: 'active', customUnit: 'months', itemId: params.get('polozka'), title: params.get('nazev') ?? '', contactId: params.get('firma') || undefined, nextDue: params.get('termin') || undefined, areaId: params.get('oblast') || undefined });
  const [loaded, setLoaded] = useState(!id);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (id && existing && !loaded) { const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = existing; void _i; void _c; void _u; setF(rest); setLoaded(true); }
  }, [existing, id, loaded]);

  // Nový úkol k zařízení: převezmi místnost a kategorii zařízení.
  useEffect(() => {
    if (id || !f.itemId) return;
    const it = items.find((i) => i.id === f.itemId);
    if (it) setF((p) => ({ ...p, roomId: p.roomId ?? it.roomId, categoryId: p.categoryId ?? it.categoryId }));
  }, [f.itemId, items, id]);

  // Nový úkol: navrhni oblast podle zařízení / názvu (jen dokud ji uživatel nezvolí sám).
  const [areaTouched, setAreaTouched] = useState(false);
  useEffect(() => {
    if (id || areaTouched || !areas.length) return;
    const it = items.find((i) => i.id === f.itemId);
    if (!f.itemId && !f.title.trim()) return;
    const path = suggestAreaPath({ title: f.title, area: f.area }, it);
    const top = areas.find((a) => !a.archived && !a.parentId && a.name === path[0]);
    const sub = top && path[1] ? areas.find((a) => !a.archived && a.parentId === top.id && a.name === path[1]) : undefined;
    const aid = sub?.id ?? top?.id;
    if (aid && aid !== f.areaId) setF((p) => ({ ...p, areaId: aid }));
  }, [f.itemId, f.title, items, areas, id, areaTouched]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kdo úkol provádí: navrhuj podle názvu, dokud to uživatel nezmění.
  const [perfTouched, setPerfTouched] = useState(false);
  useEffect(() => {
    if (perfTouched || (id && f.performer && !f.performerAuto)) return;
    const p = suggestPerformer(f);
    if (p !== f.performer) setF((x) => ({ ...x, performer: p }));
  }, [f.title, f.contactId, perfTouched, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sezónní checklist: navrhuj podle názvu u nového úkolu, dokud to uživatel nezmění.
  const [checkTouched, setCheckTouched] = useState(false);
  useEffect(() => {
    if (id || checkTouched) return;
    const c = suggestChecklists(f);
    if (c.join() !== (f.checklists ?? []).join()) setF((x) => ({ ...x, checklists: c }));
  }, [f.title, f.description, checkTouched, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleCheck = (k: SeasonKey) => {
    setCheckTouched(true);
    setF((x) => { const c = x.checklists ?? []; return { ...x, checklists: c.includes(k) ? c.filter((y) => y !== k) : [...c, k] }; });
  };
  const [fixedPick, setFixedPick] = useState('');

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const suggested = f.lastDone ? nextDueFor(f, f.lastDone) : undefined;

  const submit = async () => {
    const e = validateTask(f);
    setErrors(e);
    if (Object.keys(e).length) return toast('Zkontrolujte formulář', 'error');
    const areaId = f.areaId === undefined ? await ensureAreaPath(['Dům']) : f.areaId;
    const nid = await saveTask({ ...f, id, title: f.title.trim(), areaId, areaAuto: false, performer: f.performer ?? suggestPerformer(f), performerAuto: false,
      checklists: f.checklists ?? suggestChecklists(f), checklistAuto: false,
      seasonFrom: f.seasonFrom && f.seasonTo ? f.seasonFrom : null, seasonTo: f.seasonFrom && f.seasonTo ? f.seasonTo : null, fixedDates: f.fixedDates ?? [] });
    toast('Uloženo');
    nav(`/udrzba/${nid}`, { replace: true });
  };

  if (id && existing === null) return <Page><PageHeader title="Úkol nenalezen" back /></Page>;
  if (id && !loaded) return <Page><PageHeader title="" back /></Page>;

  return (
    <Page className="max-w-3xl">
      <PageHeader back title={id ? 'Upravit úkol' : 'Nový úkol údržby'} actions={<button className="btn-primary" onClick={submit}>Uložit</button>} />
      <Section title="Úkol">
        <div className="card-pad space-y-3">
          <Field label="Název *" error={errors.title}><TextInput value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="např. Výměna filtrů rekuperace" autoFocus={!id} /></Field>
          <Field label="Popis"><TextArea value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
        </div>
      </Section>
      <Section title="Oblast, zařízení a umístění">
        <div className="card-pad grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Zařízení (položka inventáře)">
            <Select value={f.itemId ?? ''} onChange={(v) => set('itemId', v || null)}>
              <option value="">— Žádné / oblast domu —</option>
              {[...items].sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
          <Field label="Oblast údržby" hint="Dům, Zahrada, Wellness… – upravíte v Údržbě ikonou složek">
            <Select value={f.areaId ?? ''} onChange={(v) => { setAreaTouched(true); set('areaId', v || null); }}>
              <option value="">— Bez oblasti —</option>
              {areaTree(areas).flatMap(({ area, children }) => [
                <option key={area.id} value={area.id}>{area.name}</option>,
                ...children.map((c) => <option key={c.id} value={c.id}>   › {c.name}</option>),
              ])}
            </Select>
          </Field>
          <Field label="Místnost / umístění">
            <Select value={f.roomId ?? ''} onChange={(v) => set('roomId', v || null)}>
              <option value="">—</option>
              {rooms.map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}
            </Select>
          </Field>
          <Field label="Kategorie">
            <Select value={f.categoryId ?? ''} onChange={(v) => set('categoryId', v || null)}>
              <option value="">—</option>
              {cats.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        </div>
      </Section>
      <Section title="Kdo provádí">
        <div className="card-pad space-y-3">
          <Segmented value={f.performer ?? 'self'} onChange={(v) => { setPerfTouched(true); set('performer', v); }}
            options={[{ value: 'self', label: 'Sami (domácnost)' }, { value: 'firm', label: 'Servisní firma' }]} />
          {f.performer === 'firm' && (
            <Field label="Servisní firma" hint="Když ji nevyberete, použije se firma zařízení nebo oblasti. Úkol se zobrazí i v Servisu.">
              <ContactSelect value={f.contactId} onChange={(v) => set('contactId', v)} empty="— podle zařízení / oblasti —" />
            </Field>
          )}
        </div>
      </Section>
      <Section title="Sezóna">
        <div className="card-pad space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SEASONS.map((se) => (
              <label key={se.key} className="flex items-center gap-3 rounded-xl bg-ios-gray6 px-3 py-2.5 cursor-pointer min-w-0">
                <input type="checkbox" className="w-5 h-5 shrink-0 accent-ios-blue" checked={!!f.checklists?.includes(se.key)} onChange={() => toggleCheck(se.key)} />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium">{se.name}</span>
                  <span className="block text-[12px] text-ios-gray">checklist {se.short}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Provádí se jen v měsících" hint="Termín mimo sezónu se posune na její začátek">
              <div className="flex items-center gap-2">
                <Select value={String(f.seasonFrom ?? '')} onChange={(v) => setF((x) => ({ ...x, seasonFrom: v ? Number(v) : null, seasonTo: v ? x.seasonTo ?? Number(v) : null }))}>
                  <option value="">celý rok</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </Select>
                {f.seasonFrom ? <>
                  <span className="text-ios-gray">–</span>
                  <Select value={String(f.seasonTo ?? '')} onChange={(v) => set('seasonTo', v ? Number(v) : null)}>
                    {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </Select>
                </> : null}
              </div>
            </Field>
            <Field label="Pevné termíny v roce" hint="Mají přednost před frekvencí (např. 1. 4. a 1. 10.)">
              <div className="flex flex-wrap items-center gap-2">
                {(f.fixedDates ?? []).map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full bg-ios-blue/10 text-ios-blue text-[14px]">
                    {Number(d.slice(3))}. {Number(d.slice(0, 2))}.
                    <button className="w-6 h-6 flex items-center justify-center" aria-label="Odebrat termín" onClick={() => set('fixedDates', (f.fixedDates ?? []).filter((x) => x !== d))}><X size={14} /></button>
                  </span>
                ))}
                <TextInput type="date" className="w-auto min-w-0 flex-1" value={fixedPick} aria-label="Přidat pevný termín" onChange={(e) => {
                  const v = e.target.value; setFixedPick('');
                  if (v) { const md = v.slice(5); set('fixedDates', [...new Set([...(f.fixedDates ?? []), md])].sort()); }
                }} />
              </div>
            </Field>
          </div>
        </div>
      </Section>
      <Section title="Plán">
        <div className="card-pad space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Frekvence">
              <Select value={f.frequency} onChange={(v) => set('frequency', v as Frequency)}>
                {Object.entries(FREQUENCY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            {f.frequency === 'custom' && (
              <Field label="Každých" error={errors.customInterval}>
                <div className="flex gap-2">
                  <TextInput type="number" min={1} value={f.customInterval ?? ''} onChange={(e) => set('customInterval', e.target.value ? Number(e.target.value) : undefined)} className="w-24" />
                  <Select value={f.customUnit ?? 'months'} onChange={(v) => set('customUnit', v as IntervalUnit)}>
                    {Object.entries(UNIT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </Select>
                </div>
              </Field>
            )}
            <Field label="Datum posledního provedení"><TextInput type="date" value={f.lastDone ?? ''} onChange={(e) => set('lastDone', e.target.value || undefined)} /></Field>
            <Field label="Datum dalšího provedení" error={errors.nextDue} hint={suggested && suggested !== f.nextDue ? `Podle frekvence: ${fmtDate(suggested)}` : undefined}>
              <div className="flex gap-2">
                <TextInput type="date" value={f.nextDue ?? ''} onChange={(e) => set('nextDue', e.target.value || undefined)} />
                {suggested && suggested !== f.nextDue && <button className="btn-secondary h-10 px-3 text-[13px]" onClick={() => set('nextDue', suggested)}>Použít</button>}
              </div>
            </Field>
            <Field label="Odpovědná osoba"><TextInput value={f.assignee ?? ''} onChange={(e) => set('assignee', e.target.value)} list="people" /></Field>
            <Field label="Stav">
              <Select value={f.status} onChange={(v) => set('status', v as TaskStatus)}>
                {Object.entries(TASK_STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Předpokládané náklady"><MoneyInput value={f.estimatedCost} onChange={(v) => set('estimatedCost', v)} /></Field>
            <Field label="Skutečné náklady (poslední)"><MoneyInput value={f.actualCost} onChange={(v) => set('actualCost', v)} /></Field>
          </div>
          <datalist id="people">{people.map((p) => <option key={p} value={p} />)}</datalist>
          <Field label="Poznámky"><TextArea value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
        </div>
      </Section>
      <div className="flex justify-end gap-2 mt-6">
        <button className="btn-secondary" onClick={() => nav(-1)}>Zrušit</button>
        <button className="btn-primary" onClick={submit}>Uložit</button>
      </div>
    </Page>
  );
}
