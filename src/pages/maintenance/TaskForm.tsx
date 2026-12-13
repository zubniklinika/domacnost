import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Field, MoneyInput, Page, PageHeader, Section, Select, TextArea, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { Frequency, IntervalUnit, MaintenanceTask, TaskStatus } from '../../db/types';
import { fmtDate } from '../../lib/format';
import { roomPath, useCategories, useItems, useMap, useRooms } from '../../lib/hooks';
import { FREQUENCY_LABELS, TASK_STATUS_LABELS, UNIT_LABELS } from '../../lib/labels';
import { saveTask } from '../../lib/repo';
import { computeNextDue } from '../../lib/schedule';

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
  const people = useLiveQuery(async () => [...new Set([...(await db.tasks.toArray()).map((t) => t.assignee), ...(await db.taskLogs.toArray()).map((l) => l.person)].filter(Boolean) as string[])]) ?? [];
  const [f, setF] = useState<Form>({ title: '', frequency: 'yearly', status: 'active', customUnit: 'months', itemId: params.get('polozka') });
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

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const suggested = f.lastDone ? computeNextDue(f.lastDone, f.frequency, f.customInterval, f.customUnit) : undefined;

  const submit = async () => {
    const e = validateTask(f);
    setErrors(e);
    if (Object.keys(e).length) return toast('Zkontrolujte formulář', 'error');
    const nid = await saveTask({ ...f, id, title: f.title.trim() });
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
      <Section title="Zařízení a umístění">
        <div className="card-pad grid sm:grid-cols-2 gap-3">
          <Field label="Zařízení (položka inventáře)">
            <Select value={f.itemId ?? ''} onChange={(v) => set('itemId', v || null)}>
              <option value="">— Žádné / oblast domu —</option>
              {[...items].sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
          <Field label="Oblast" hint="Pokud úkol není vázán na zařízení"><TextInput value={f.area ?? ''} onChange={(e) => set('area', e.target.value)} placeholder="např. Zahrada, Střecha" /></Field>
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
