import { useLiveQuery } from 'dexie-react-hooks';
import { ContactSelect } from '../../components/ContactCard';
import { Camera, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Field, MoneyInput, Page, PageHeader, Section, Select, TextArea, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { CustomField, Item, ItemCondition } from '../../db/types';
import { addDocumentFromFile } from '../../lib/files';
import { roomPath, useCategories, useMap, useRooms } from '../../lib/hooks';
import { CONDITION_LABELS, VALUATION_HINTS } from '../../lib/labels';
import { saveItem } from '../../lib/repo';

type Form = Omit<Item, 'id' | 'createdAt' | 'updatedAt'>;

const EMPTY: Form = { name: '', customFields: [], archived: 0 };

export function validateItem(f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name?.trim()) e.name = 'Název je povinný';
  if (f.name && f.name.length > 200) e.name = 'Název je příliš dlouhý';
  if (f.warrantyFrom && f.warrantyTo && f.warrantyTo < f.warrantyFrom) e.warrantyTo = 'Konec záruky je před jejím začátkem';
  for (const k of ['purchasePrice', 'marketValue', 'replacementValue'] as const) {
    const v = f[k];
    if (v != null && (!Number.isFinite(v) || v < 0)) e[k] = 'Neplatná částka';
  }
  if (f.purchaseDate && f.purchaseDate > new Date().toISOString().slice(0, 10)) e.purchaseDate = 'Datum pořízení je v budoucnosti';
  return e;
}

export default function ItemForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { toast } = useUI();
  const existing = useLiveQuery(async () => (id ? (await db.items.get(id)) ?? null : undefined), [id]);
  const rooms = useRooms();
  const cats = useCategories();
  const roomMap = useMap(rooms);
  const allKeys = useLiveQuery(async () => {
    const s = new Set<string>();
    (await db.items.toArray()).forEach((i) => i.customFields?.forEach((f) => f.key && s.add(f.key)));
    return [...s].sort((a, b) => a.localeCompare(b, 'cs'));
  }) ?? [];
  const suppliers = useLiveQuery(async () => [...new Set((await db.items.toArray()).map((i) => i.supplier).filter(Boolean) as string[])]) ?? [];
  const brands = useLiveQuery(async () => [...new Set((await db.items.toArray()).map((i) => i.brand).filter(Boolean) as string[])]) ?? [];

  const [f, setF] = useState<Form>(() => ({ ...EMPTY, roomId: params.get('mistnost'), categoryId: params.get('kategorie') }));
  const [loaded, setLoaded] = useState(!id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [valNote, setValNote] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existing && !loaded) {
      const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = existing;
      void _i; void _c; void _u;
      setF({ ...rest, customFields: rest.customFields ?? [] });
      setLoaded(true);
    }
  }, [existing, loaded]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const topCats = (cats ?? []).filter((c) => !c.parentId);
  const subCats = useMemo(() => (cats ?? []).filter((c) => c.parentId && c.parentId === f.categoryId), [cats, f.categoryId]);
  const valuesChanged = !!existing && (existing.purchasePrice !== f.purchasePrice || existing.marketValue !== f.marketValue || existing.replacementValue !== f.replacementValue);

  const submit = async () => {
    const e = validateItem(f);
    setErrors(e);
    if (Object.keys(e).length) { toast('Zkontrolujte zvýrazněná pole', 'error'); return; }
    setSaving(true);
    try {
      const clean: Form = {
        ...f,
        name: f.name.trim(),
        customFields: (f.customFields ?? []).filter((c) => c.key.trim() || c.value.trim()).map((c) => ({ key: c.key.trim(), value: c.value.trim() })),
        subcategoryId: subCats.some((s) => s.id === f.subcategoryId) ? f.subcategoryId : null,
      };
      const newId = await saveItem({ ...clean, id }, valNote || undefined);
      for (const p of photos) await addDocumentFromFile(p, 'photo', { itemId: newId });
      toast(id ? 'Změny uloženy' : 'Položka přidána');
      nav(`/inventar/${newId}`, { replace: true });
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (id && existing === null) return <Page><PageHeader title="Položka nenalezena" back /></Page>;
  if (id && !loaded) return <Page><PageHeader title="Načítání…" back /></Page>;

  const cf = f.customFields ?? [];
  const setCf = (i: number, patch: Partial<CustomField>) => set('customFields', cf.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <Page className="max-w-3xl">
      <PageHeader title={id ? 'Upravit položku' : 'Nová položka'} back
        actions={<button className="btn-primary" onClick={submit} disabled={saving}>{saving ? 'Ukládám…' : 'Uložit'}</button>} />

      <Section title="Základní údaje">
        <div className="card-pad space-y-3">
          <Field label="Název *" error={errors.name}>
            <TextInput value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="např. Tepelné čerpadlo" autoFocus={!id} />
          </Field>
          <Grid>
            <Field label="Značka"><TextInput value={f.brand ?? ''} onChange={(e) => set('brand', e.target.value)} list="brands" /></Field>
            <Field label="Model"><TextInput value={f.model ?? ''} onChange={(e) => set('model', e.target.value)} /></Field>
            <Field label="Výrobní číslo"><TextInput value={f.manufacturerNumber ?? ''} onChange={(e) => set('manufacturerNumber', e.target.value)} /></Field>
            <Field label="Sériové číslo"><TextInput value={f.serialNumber ?? ''} onChange={(e) => set('serialNumber', e.target.value)} /></Field>
          </Grid>
          <datalist id="brands">{brands.map((b) => <option key={b} value={b} />)}</datalist>
        </div>
      </Section>

      <Section title="Zařazení a umístění">
        <div className="card-pad space-y-3">
          <Grid>
            <Field label="Kategorie">
              <Select value={f.categoryId ?? ''} onChange={(v) => setF((p) => ({ ...p, categoryId: v || null, subcategoryId: null }))}>
                <option value="">— Bez kategorie —</option>
                {topCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Podkategorie" hint={subCats.length ? undefined : 'Podkategorie lze vytvořit ve správě kategorií'}>
              <Select value={f.subcategoryId ?? ''} onChange={(v) => set('subcategoryId', v || null)} disabled={!subCats.length}>
                <option value="">—</option>
                {subCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Místnost">
              <Select value={f.roomId ?? ''} onChange={(v) => set('roomId', v || null)}>
                <option value="">— Bez místnosti —</option>
                {(rooms ?? []).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}
              </Select>
            </Field>
            <Field label="Přesné umístění"><TextInput value={f.location ?? ''} onChange={(e) => set('location', e.target.value)} placeholder="např. skříň vlevo, horní police" /></Field>
          </Grid>
        </div>
      </Section>

      <Section title="Pořízení a záruka">
        <div className="card-pad space-y-3">
          <Grid>
            <Field label="Datum pořízení" error={errors.purchaseDate}><TextInput type="date" value={f.purchaseDate ?? ''} onChange={(e) => set('purchaseDate', e.target.value || undefined)} /></Field>
            <Field label="Dodavatel"><TextInput value={f.supplier ?? ''} onChange={(e) => set('supplier', e.target.value)} list="suppliers" /></Field>
            <Field label="Servisní firma" hint="Zobrazí se u údržby a servisu zařízení"><ContactSelect value={f.contactId} onChange={(v) => set('contactId', v)} /></Field>
            <Field label="Záruka od"><TextInput type="date" value={f.warrantyFrom ?? ''} onChange={(e) => set('warrantyFrom', e.target.value || undefined)} /></Field>
            <Field label="Záruka do" error={errors.warrantyTo}><TextInput type="date" value={f.warrantyTo ?? ''} onChange={(e) => set('warrantyTo', e.target.value || undefined)} /></Field>
          </Grid>
          <datalist id="suppliers">{suppliers.map((b) => <option key={b} value={b} />)}</datalist>
        </div>
      </Section>

      <Section title="Ocenění">
        <div className="card-pad space-y-3">
          <Grid>
            <Field label="Pořizovací cena" hint={VALUATION_HINTS.purchase} error={errors.purchasePrice}><MoneyInput value={f.purchasePrice} onChange={(v) => set('purchasePrice', v)} /></Field>
            <Field label="Aktuální tržní hodnota" hint={VALUATION_HINTS.market} error={errors.marketValue}><MoneyInput value={f.marketValue} onChange={(v) => set('marketValue', v)} /></Field>
            <Field label="Datum posledního ocenění"><TextInput type="date" value={f.lastValuationDate ?? ''} onChange={(e) => set('lastValuationDate', e.target.value || undefined)} /></Field>
          </Grid>
          {(valuesChanged || !id) && (
            <Field label="Poznámka k ocenění" hint="Změna hodnot se zapíše do historie ocenění">
              <TextInput value={valNote} onChange={(e) => setValNote(e.target.value)} placeholder="např. odhad dle inzerátů" />
            </Field>
          )}
        </div>
      </Section>

      <Section title="Stav a poznámka">
        <div className="card-pad space-y-3">
          <Field label="Stav položky">
            <Select value={f.condition ?? ''} onChange={(v) => set('condition', (v || undefined) as ItemCondition | undefined)}>
              <option value="">—</option>
              {Object.entries(CONDITION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Poznámka"><TextArea value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
        </div>
      </Section>

      <Section title="Vlastní pole" action={<button className="btn-plain h-8 text-[14px]" onClick={() => set('customFields', [...cf, { key: '', value: '' }])}><Plus size={16} /> Přidat pole</button>}>
        <div className="card-pad space-y-2">
          {cf.length === 0 && <div className="text-[14px] text-ios-gray">Rozšiřte evidenci o libovolné údaje – např. „Výkon“, „Číslo smlouvy“, „Barva“.</div>}
          {cf.map((c, i) => (
            <div key={i} className="flex gap-2">
              <TextInput className="w-2/5" value={c.key} onChange={(e) => setCf(i, { key: e.target.value })} placeholder="Název pole" list="cf-keys" />
              <TextInput className="flex-1" value={c.value} onChange={(e) => setCf(i, { value: e.target.value })} placeholder="Hodnota" />
              <button className="btn-icon text-ios-red shrink-0" onClick={() => set('customFields', cf.filter((_, j) => j !== i))}><Trash2 size={17} /></button>
            </div>
          ))}
          <datalist id="cf-keys">{allKeys.map((k) => <option key={k} value={k} />)}</datalist>
        </div>
      </Section>

      {!id && (
        <Section title="Fotografie">
          <div className="card-pad">
            <label className="btn-secondary cursor-pointer"><Camera size={17} /> Vybrat fotografie
              <input type="file" accept="image/*" multiple hidden onChange={(e) => setPhotos([...photos, ...Array.from(e.target.files ?? [])])} />
            </label>
            {photos.length > 0 && <div className="text-[14px] text-ios-gray mt-2">{photos.length} fotografií bude uloženo s položkou. Další přílohy (faktury, návody…) přidáte v kartě položky.</div>}
          </div>
        </Section>
      )}

      <div className="flex justify-end gap-2 mt-6">
        <button className="btn-secondary" onClick={() => nav(-1)}>Zrušit</button>
        <button className="btn-primary" onClick={submit} disabled={saving}>{saving ? 'Ukládám…' : 'Uložit'}</button>
      </div>
    </Page>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>;
}
