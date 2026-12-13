import { useLiveQuery } from 'dexie-react-hooks';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Empty, List, Page, PageHeader, Section, Segmented, useUI } from '../components/ui';
import { db } from '../db/db';
import { fmtDate } from '../lib/format';
import { deleteCategory, deleteRoom, hardDeleteContact, hardDeleteDocument, hardDeleteItem, hardDeleteService, hardDeleteTask, setArchived } from '../lib/repo';

type T = 'items' | 'rooms' | 'categories' | 'tasks' | 'services' | 'contacts' | 'documents';
const LABELS: Record<T, string> = { items: 'Inventář', rooms: 'Místnosti', categories: 'Kategorie', tasks: 'Údržba', services: 'Servis', contacts: 'Kontakty', documents: 'Dokumenty' };

export default function ArchivePage() {
  const nav = useNavigate();
  const { confirm, toast } = useUI();
  const [t, setT] = useState<T>('items');
  const rows = useLiveQuery(() => db.table(t).filter((r) => !!r.archived).toArray(), [t]) ?? [];

  const title = (r: Record<string, unknown>) => String(r.name ?? r.title ?? (r.date ? `Servis ${fmtDate(String(r.date))}` : 'Záznam'));
  const open = (r: { id: string }) => {
    const path = { items: `/inventar/${r.id}`, tasks: `/udrzba/${r.id}`, services: `/servis/${r.id}`, rooms: `/mistnosti/${r.id}` } as Record<string, string>;
    if (path[t]) nav(path[t]);
  };
  const hardDelete = async (r: { id: string }) => {
    if (!(await confirm({ title: 'Trvale smazat?', message: `„${title(r)}“ bude nevratně odstraněno včetně navázané historie.`, danger: true, confirmLabel: 'Trvale smazat', requireText: 'SMAZAT' }))) return;
    const fn: Record<T, (id: string) => Promise<void>> = {
      items: hardDeleteItem, tasks: hardDeleteTask, services: hardDeleteService, contacts: hardDeleteContact, documents: hardDeleteDocument,
      rooms: (id) => deleteRoom(id, null), categories: (id) => deleteCategory(id, null),
    };
    await fn[t](r.id);
    toast('Smazáno');
  };

  return (
    <Page>
      <PageHeader title="Archiv" subtitle="Archivované záznamy zůstávají zachovány včetně historie" />
      <div className="mt-2"><Segmented value={t} onChange={setT} options={(Object.keys(LABELS) as T[]).map((k) => ({ value: k, label: LABELS[k] }))} /></div>
      <Section>
        {rows.length === 0 ? <Empty title="Archiv je prázdný" /> : (
          <List>
            {rows.map((r) => (
              <div key={r.id} className="row-link" onClick={() => open(r)}>
                <div className="flex-1 min-w-0"><div className="text-[15px] truncate">{title(r)}</div><div className="text-[12px] text-ios-gray">Archivováno {fmtDate(String(r.updatedAt).slice(0, 10))}</div></div>
                <button className="btn-secondary h-8 text-[13px]" onClick={async (e) => { e.stopPropagation(); await setArchived(t, r.id, false); toast('Obnoveno'); }}><ArchiveRestore size={15} /> Obnovit</button>
                <button className="btn-icon text-ios-red" onClick={(e) => { e.stopPropagation(); hardDelete(r); }}><Trash2 size={16} /></button>
              </div>
            ))}
          </List>
        )}
      </Section>
    </Page>
  );
}
