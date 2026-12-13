import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, ArchiveRestore, CalendarPlus, Pencil, Trash2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Attachments } from '../../components/Attachments';
import { Badge, KeyVal, List, Page, PageHeader, Section, useUI } from '../../components/ui';
import { db } from '../../db/db';
import { fmtDate, fmtMoney, today } from '../../lib/format';
import { SERVICE_TYPE_COLORS, SERVICE_TYPE_LABELS } from '../../lib/labels';
import { hardDeleteService, saveTask, setArchived } from '../../lib/repo';
import { ContactCard } from '../../components/ContactCard';

export default function ServiceDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const s = useLiveQuery(async () => (await db.services.get(id)) ?? null, [id]);
  const item = useLiveQuery(() => (s?.itemId ? db.items.get(s.itemId) : undefined), [s?.itemId]);
  const contact = useLiveQuery(() => (s?.contactId ? db.contacts.get(s.contactId) : undefined), [s?.contactId]);
  const plan = useLiveQuery(async () => {
    if (!s) return null;
    const byId = s.taskId ? await db.tasks.get(s.taskId) : undefined;
    if (byId && !byId.archived) return byId;
    if (!s.itemId) return null;
    const l = await db.tasks.where('itemId').equals(s.itemId).filter((t) => !t.archived && t.status !== 'done').toArray();
    return l.find((t) => t.performer === 'firm') ?? null;
  }, [s?.taskId, s?.itemId]);
  if (s === undefined) return <Page><PageHeader title="" back="/servis" /></Page>;
  if (!s) return <Page><PageHeader title="Záznam nenalezen" back="/servis" /></Page>;
  const warrantyActive = s.repairWarrantyTo && s.repairWarrantyTo >= today();

  return (
    <Page>
      <PageHeader back title={item?.name ?? 'Servisní zásah'}
        subtitle={<span className="inline-flex gap-1.5 flex-wrap items-center"><Badge color={SERVICE_TYPE_COLORS[s.type]}>{SERVICE_TYPE_LABELS[s.type]}</Badge>{fmtDate(s.date)}{s.archived ? <Badge color="#ff9500">Archivováno</Badge> : null}</span>}
        actions={<button className="btn-secondary" onClick={() => nav(`/servis/${s.id}/upravit`)}><Pencil size={16} /> <span className="hidden sm:inline">Upravit</span></button>} />
      <Section title="Údaje">
        <List>
          <KeyVal label="Zařízení" value={item ? <button className="text-ios-blue" onClick={() => nav(`/inventar/${item.id}`)}>{item.name}</button> : null} />
          <KeyVal label="Technik" value={s.technician} />
          <KeyVal label="Náklady" value={s.cost != null && fmtMoney(s.cost)} />
          <KeyVal label="Záruka na opravu" value={s.repairWarrantyTo && <span>{fmtDate(s.repairWarrantyTo)} {warrantyActive ? <Badge color="#34c759">platná</Badge> : <Badge color="#8e8e93">skončila</Badge>}</span>} />
          <KeyVal label="Další doporučený servis" value={s.nextServiceDate && fmtDate(s.nextServiceDate)} />
        </List>
      </Section>
      {contact && <Section title="Servisní firma"><ContactCard contact={contact} subject={item?.name} /></Section>}
      {!s.archived && (
        <Section title="Další servis">
          <div className="card-pad space-y-2">
            {plan ? (
              <>
                <div className="text-[14px]">Plán v údržbě: <button className="text-ios-blue" onClick={() => nav(`/udrzba/${plan.id}`)}>{plan.title}</button> · {plan.nextDue ? fmtDate(plan.nextDue) : 'bez termínu'}</div>
                {s.nextServiceDate && s.nextServiceDate !== plan.nextDue && (
                  <button className="btn-secondary" onClick={async () => { await saveTask({ ...plan, nextDue: s.nextServiceDate, status: 'active' }); toast(`Termín nastaven na ${fmtDate(s.nextServiceDate)}`); }}>
                    <CalendarPlus size={16} /> Nastavit termín na {fmtDate(s.nextServiceDate)}
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="text-[14px] text-ios-gray">K tomuto zásahu není naplánovaný opakovaný servis.</div>
                <button className="btn-secondary" onClick={() => {
                  const q = new URLSearchParams({ nazev: `Servis${item ? ` – ${item.name}` : ''}`, ...(s.itemId ? { polozka: s.itemId } : {}), ...(s.contactId ? { firma: s.contactId } : {}), ...(s.nextServiceDate ? { termin: s.nextServiceDate } : {}) });
                  nav(`/udrzba/novy?${q}`);
                }}><CalendarPlus size={16} /> Naplánovat další servis</button>
              </>
            )}
          </div>
        </Section>
      )}
      {s.fault && <Section title="Popis závady"><div className="card-pad whitespace-pre-wrap text-[15px]">{s.fault}</div></Section>}
      {s.repair && <Section title="Provedená oprava"><div className="card-pad whitespace-pre-wrap text-[15px]">{s.repair}</div></Section>}
      {s.note && <Section title="Poznámka"><div className="card-pad whitespace-pre-wrap text-[15px]">{s.note}</div></Section>}
      <Attachments links={{ serviceId: s.id }} title="Faktura, protokol, fotografie" categories={['photo', 'invoice', 'receipt', 'service', 'revision', 'warranty', 'other']} defaultCategory="invoice" />
      <Section title="Správa">
        <div className="card-pad flex gap-2 flex-wrap">
          {s.archived ? (
            <>
              <button className="btn-secondary" onClick={() => setArchived('services', s.id, false)}><ArchiveRestore size={16} /> Obnovit</button>
              <button className="btn-danger" onClick={async () => {
                if (await confirm({ title: 'Trvale smazat servisní záznam?', message: 'Akci nelze vrátit. Přílohy zůstanou v archivu dokumentů.', danger: true, confirmLabel: 'Smazat', requireText: 'SMAZAT' })) { await hardDeleteService(s.id); nav('/servis', { replace: true }); }
              }}><Trash2 size={16} /> Trvale smazat</button>
            </>
          ) : (
            <button className="btn-danger" onClick={async () => {
              if (await confirm({ title: 'Archivovat záznam?', message: 'Záznam zůstane v servisní historii archivu a lze jej obnovit.', confirmLabel: 'Archivovat' })) { await setArchived('services', s.id, true); toast('Archivováno'); }
            }}><Archive size={16} /> Archivovat</button>
          )}
        </div>
      </Section>
    </Page>
  );
}
