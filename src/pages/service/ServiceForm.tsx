import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Field, MoneyInput, Page, PageHeader, Section, Select, TextArea, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { ServiceRecord, ServiceType } from '../../db/types';
import { today } from '../../lib/format';
import { useItems } from '../../lib/hooks';
import { SERVICE_TYPE_LABELS } from '../../lib/labels';
import { saveContact, saveService } from '../../lib/repo';

type Form = Omit<ServiceRecord, 'id' | 'createdAt' | 'updatedAt'>;

export function validateService(f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.date) e.date = 'Zadejte datum';
  if (f.cost != null && f.cost < 0) e.cost = 'Neplatná částka';
  if (f.nextServiceDate && f.date && f.nextServiceDate < f.date) e.nextServiceDate = 'Termín je před datem zásahu';
  if (!f.itemId && !f.fault?.trim() && !f.repair?.trim()) e.itemId = 'Vyberte zařízení nebo vyplňte popis';
  return e;
}

export default function ServiceForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { toast } = useUI();
  const existing = useLiveQuery(async () => (id ? (await db.services.get(id)) ?? null : undefined), [id]);
  const items = useItems() ?? [];
  const contacts = useLiveQuery(() => db.contacts.filter((c) => !c.archived).sortBy('name')) ?? [];
  const technicians = useLiveQuery(async () => [...new Set((await db.services.toArray()).map((s) => s.technician).filter(Boolean) as string[])]) ?? [];
  const [f, setF] = useState<Form>({ date: today(), type: (params.get('typ') as ServiceType) || 'repair', itemId: params.get('polozka'), contactId: params.get('firma') || undefined, taskId: params.get('ukol') || undefined });
  const [loaded, setLoaded] = useState(!id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newContact, setNewContact] = useState('');

  useEffect(() => {
    if (id && existing && !loaded) { const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = existing; void _i; void _c; void _u; setF(rest); setLoaded(true); }
  }, [existing, id, loaded]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    const e = validateService(f);
    setErrors(e);
    if (Object.keys(e).length) return toast('Zkontrolujte formulář', 'error');
    let contactId = f.contactId;
    if (newContact.trim()) contactId = await saveContact({ name: newContact.trim() });
    const nid = await saveService({ ...f, contactId, id });
    toast('Uloženo');
    nav(`/servis/${nid}`, { replace: true });
  };
  if (id && existing === null) return <Page><PageHeader title="Záznam nenalezen" back /></Page>;
  if (id && !loaded) return <Page><PageHeader title="" back /></Page>;

  return (
    <Page className="max-w-3xl">
      <PageHeader back title={id ? 'Upravit servisní záznam' : 'Nový servisní zásah'} actions={<button className="btn-primary" onClick={submit}>Uložit</button>} />
      <Section title="Zásah">
        <div className="card-pad grid sm:grid-cols-2 gap-3">
          <Field label="Datum *" error={errors.date}><TextInput type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
          <Field label="Typ zásahu">
            <Select value={f.type} onChange={(v) => set('type', v as ServiceType)}>
              {Object.entries(SERVICE_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Zařízení" error={errors.itemId} className="sm:col-span-2">
            <Select value={f.itemId ?? ''} onChange={(v) => set('itemId', v || null)}>
              <option value="">— Nevybráno —</option>
              {[...items].sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
        </div>
      </Section>
      <Section title="Servisní firma">
        <div className="card-pad grid sm:grid-cols-2 gap-3">
          <Field label="Firma">
            <Select value={f.contactId ?? ''} onChange={(v) => { set('contactId', v || null); setNewContact(''); }}>
              <option value="">—</option>
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="… nebo nová firma" hint="Uloží se do kontaktů servisních firem">
            <div className="relative"><Plus size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ios-gray" />
              <TextInput className="pl-8" value={newContact} onChange={(e) => setNewContact(e.target.value)} placeholder="Název firmy" /></div>
          </Field>
          <Field label="Technik"><TextInput value={f.technician ?? ''} onChange={(e) => set('technician', e.target.value)} list="techs" /></Field>
          <datalist id="techs">{technicians.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
      </Section>
      <Section title="Popis">
        <div className="card-pad space-y-3">
          <Field label="Popis závady / důvod zásahu"><TextArea value={f.fault ?? ''} onChange={(e) => set('fault', e.target.value)} /></Field>
          <Field label="Provedená oprava / činnost"><TextArea value={f.repair ?? ''} onChange={(e) => set('repair', e.target.value)} /></Field>
        </div>
      </Section>
      <Section title="Náklady a záruka">
        <div className="card-pad grid sm:grid-cols-2 gap-3">
          <Field label="Náklady" error={errors.cost}><MoneyInput value={f.cost} onChange={(v) => set('cost', v)} /></Field>
          <Field label="Záruka na opravu do"><TextInput type="date" value={f.repairWarrantyTo ?? ''} onChange={(e) => set('repairWarrantyTo', e.target.value || undefined)} /></Field>
          <Field label="Další doporučený servis" error={errors.nextServiceDate}><TextInput type="date" value={f.nextServiceDate ?? ''} onChange={(e) => set('nextServiceDate', e.target.value || undefined)} /></Field>
          <Field label="Poznámka" className="sm:col-span-2"><TextArea value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
        </div>
      </Section>
      <p className="text-[13px] text-ios-gray mt-3 px-2">Fakturu, protokol a fotografie přidáte po uložení v detailu záznamu.</p>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-secondary" onClick={() => nav(-1)}>Zrušit</button>
        <button className="btn-primary" onClick={submit}>Uložit</button>
      </div>
    </Page>
  );
}
