import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, Globe, Mail, Phone, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Empty, Field, Page, PageHeader, SearchInput, Segmented, Select, Sheet, TextArea, TextInput, useUI } from '../../components/ui';
import { CONTACT_TYPE_LABELS } from '../../lib/labels';
import type { ContactType } from '../../db/types';
import { db } from '../../db/db';
import type { Contact } from '../../db/types';
import { fmtMoney, norm, sum } from '../../lib/format';
import { saveContact, setArchived } from '../../lib/repo';

export default function Contacts() {
  const contacts = useLiveQuery(() => db.contacts.filter((c) => !c.archived).sortBy('name'));
  const services = useLiveQuery(() => db.services.toArray()) ?? [];
  const [edit, setEdit] = useState<Contact | null | undefined>(undefined);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [type, setType] = useState<ContactType | 'all'>('all');
  const types = [...new Set((contacts ?? []).map((c) => c.type ?? 'service'))];
  const list = (contacts ?? []).filter((c) => type === 'all' || (c.type ?? 'service') === type).filter((c) => !q || norm([c.name, c.specialization, c.person, c.phone, c.email].join(' ')).includes(norm(q)));

  return (
    <Page>
      <PageHeader back title="Kontakty" subtitle="Servisní firmy, revizní technici, řemeslníci a dodavatelé"
        actions={<button className="btn-primary" onClick={() => setEdit(null)}><Plus size={18} /> <span className="hidden sm:inline">Kontakt</span></button>} />
      <div className="mt-2 space-y-2.5"><SearchInput value={q} onChange={setQ} />
        {types.length > 1 && <Segmented value={type} onChange={setType} options={[{ value: 'all', label: 'Vše' }, ...types.map((t) => ({ value: t, label: CONTACT_TYPE_LABELS[t] }))]} />}
      </div>
      {contacts && contacts.length === 0 ? (
        <div className="mt-6"><Empty icon={<Building2 size={24} />} title="Žádné kontakty" action={<button className="btn-primary" onClick={() => setEdit(null)}>Přidat kontakt</button>} /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
          {list.map((c) => {
            const svc = services.filter((s) => s.contactId === c.id);
            return (
              <div key={c.id} className="card-pad cursor-pointer hover:shadow-md transition min-w-0" onClick={() => nav(`/servis/firmy/${c.id}`)}>
                <div className="flex items-start gap-2 min-w-0"><div className="font-semibold flex-1 min-w-0 break-words">{c.name}</div><Badge color="#5856d6">{CONTACT_TYPE_LABELS[c.type ?? 'service']}</Badge></div>
                {c.specialization && <div className="text-[13px] text-ios-gray break-words">{c.specialization}</div>}
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[14px]" onClick={(e) => e.stopPropagation()}>
                  {c.phone && <a className="text-ios-blue inline-flex items-center gap-1" href={`tel:${c.phone}`}><Phone size={14} />{c.phone}</a>}
                  {c.email && <a className="text-ios-blue inline-flex items-center gap-1 min-w-0 break-all" href={`mailto:${c.email}`}><Mail size={14} className="shrink-0" />{c.email}</a>}
                  {c.web && <a className="text-ios-blue inline-flex items-center gap-1" href={c.web.startsWith('http') ? c.web : `https://${c.web}`} target="_blank" rel="noreferrer"><Globe size={14} />Web</a>}
                </div>
                <div className="text-[12px] text-ios-gray mt-2">{svc.length} {svc.length === 1 ? 'zásah' : svc.length >= 2 && svc.length <= 4 ? 'zásahy' : 'zásahů'} · {fmtMoney(sum(svc.map((s) => s.cost)))}</div>
              </div>
            );
          })}
        </div>
      )}
      <ContactSheet contact={edit} onClose={() => setEdit(undefined)} />
    </Page>
  );
}

export function ContactSheet({ contact, onClose }: { contact: Contact | null | undefined; onClose: () => void }) {
  const { toast, confirm } = useUI();
  const [f, setF] = useState<Partial<Contact>>({});
  const [err, setErr] = useState('');
  useEffect(() => { if (contact !== undefined) { setF(contact ?? {}); setErr(''); } }, [contact]);
  const set = (k: keyof Contact, v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    if (!f.name?.trim()) return setErr('Zadejte název');
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) return setErr('Neplatný e-mail');
    await saveContact({ ...(f as Contact), type: f.type ?? 'service', name: f.name.trim(), id: contact?.id });
    toast('Uloženo'); onClose();
  };
  return (
    <Sheet open={contact !== undefined} onClose={onClose} title={contact ? 'Upravit kontakt' : 'Nový kontakt'}
      footer={<>
        {contact && <button className="btn-danger mr-auto" onClick={async () => {
          if (await confirm({ title: 'Archivovat kontakt?', message: 'Servisní záznamy si vazbu na firmu ponechají.', confirmLabel: 'Archivovat' })) { await setArchived('contacts', contact.id, true); onClose(); }
        }}>Archivovat</button>}
        <button className="btn-primary" onClick={save}>Uložit</button>
      </>}>
      <div className="space-y-3">
        <Field label="Název firmy *" error={err}><TextInput value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
        <Field label="Typ kontaktu">
          <Select value={f.type ?? 'service'} onChange={(v) => setF((p) => ({ ...p, type: v as ContactType }))}>
            {Object.entries(CONTACT_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Zaměření"><TextInput value={f.specialization ?? ''} onChange={(e) => set('specialization', e.target.value)} placeholder="např. tepelná čerpadla, bazény" /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Kontaktní osoba"><TextInput value={f.person ?? ''} onChange={(e) => set('person', e.target.value)} /></Field>
          <Field label="Telefon"><TextInput type="tel" value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="E-mail"><TextInput type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Web"><TextInput value={f.web ?? ''} onChange={(e) => set('web', e.target.value)} /></Field>
        </div>
        <Field label="Adresa"><TextInput value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Poznámka"><TextArea value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
      </div>
    </Sheet>
  );
}
