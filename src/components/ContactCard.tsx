import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, Globe, Mail, MessageSquare, Phone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import type { Contact } from '../db/types';
import { CONTACT_TYPE_LABELS } from '../lib/labels';
import { Select } from './ui';

export const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
export const smsHref = (p: string) => `sms:${p.replace(/[^\d+]/g, '')}`;
export const webHref = (w: string) => (w.startsWith('http') ? w : `https://${w}`);

/** Karta firmy s rychlými akcemi (zavolat, SMS, e-mail, web). */
export function ContactCard({ contact, note, subject }: { contact: Contact; note?: string; subject?: string }) {
  const nav = useNavigate();
  const btn = 'flex-1 min-w-[70px] h-12 rounded-xl bg-ios-blue/10 text-ios-blue flex flex-col items-center justify-center gap-0.5 text-[12px] font-medium';
  return (
    <div className="card-pad">
      <button className="flex items-center gap-3 w-full text-left min-w-0" onClick={() => nav(`/servis/firmy/${contact.id}`)}>
        <span className="w-9 h-9 rounded-lg bg-ios-indigo/15 text-ios-indigo flex items-center justify-center shrink-0"><Building2 size={18} /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold truncate">{contact.name}</span>
          <span className="block text-[12px] text-ios-gray truncate">
            {[contact.type && CONTACT_TYPE_LABELS[contact.type], contact.specialization, contact.person, note].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      {(contact.phone || contact.email || contact.web) && (
        <div className="flex gap-2 mt-3 flex-wrap">
          {contact.phone && <a className={btn} href={telHref(contact.phone)}><Phone size={17} />Zavolat</a>}
          {contact.phone && <a className={btn} href={smsHref(contact.phone)}><MessageSquare size={17} />SMS</a>}
          {contact.email && <a className={btn} href={`mailto:${contact.email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`}><Mail size={17} />E-mail</a>}
          {contact.web && <a className={btn} href={webHref(contact.web)} target="_blank" rel="noreferrer"><Globe size={17} />Web</a>}
        </div>
      )}
      {contact.phone && <div className="text-[13px] text-ios-gray mt-2 break-words">{contact.phone}{contact.email ? ` · ${contact.email}` : ''}</div>}
    </div>
  );
}

/** Výběr firmy z kontaktů. */
export function ContactSelect({ value, onChange, empty = '— Žádná —' }: { value?: string | null; onChange: (v: string | null) => void; empty?: string }) {
  const contacts = useLiveQuery(() => db.contacts.filter((c) => !c.archived || c.id === value).sortBy('name')) ?? [];
  return (
    <Select value={value ?? ''} onChange={(v) => onChange(v || null)}>
      <option value="">{empty}</option>
      {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.specialization ? ` – ${c.specialization}` : ''}</option>)}
    </Select>
  );
}
