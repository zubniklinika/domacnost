import { useLiveQuery } from 'dexie-react-hooks';
import { FileText, Image as ImageIcon, Pencil, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { ACCEPT_DOCS, DocEditSheet, Thumb } from '../components/Attachments';
import { Fab } from '../components/Layout';
import { Empty, Field, Page, PageHeader, SearchInput, Section, Segmented, Select, Sheet, cx, useUI } from '../components/ui';
import { db } from '../db/db';
import type { DocCategory, DocumentRecord } from '../db/types';
import { addDocumentFromFile, openStoredFile } from '../lib/files';
import { fmtBytes, fmtDate, norm, sum } from '../lib/format';
import { useItems, useMap } from '../lib/hooks';
import { DOC_CATEGORY_LABELS, DOC_GROUPS } from '../lib/labels';
import { setArchived } from '../lib/repo';

export default function Documents() {
  const docs = useLiveQuery(() => db.documents.filter((d) => !d.archived).toArray());
  const items = useItems(true) ?? [];
  const itemMap = useMap(items);
  const services = useMap(useLiveQuery(() => db.services.toArray()));
  const tasks = useMap(useLiveQuery(() => db.tasks.toArray()));
  const { toast, confirm } = useUI();
  const [group, setGroup] = useState('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [edit, setEdit] = useState<DocumentRecord | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upCat, setUpCat] = useState<DocCategory>('house');
  const [upItem, setUpItem] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const g = DOC_GROUPS.find((x) => x.key === group);
    return (docs ?? [])
      .filter((d) => !g || g.cats.includes(d.category))
      .filter((d) => !q || norm([d.name, d.note, DOC_CATEGORY_LABELS[d.category], d.itemId && itemMap.get(d.itemId)?.name].join(' ')).includes(norm(q)))
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.createdAt.localeCompare(a.createdAt));
  }, [docs, group, q, itemMap]);

  const counts = useMemo(() => Object.fromEntries(DOC_GROUPS.map((g) => [g.key, (docs ?? []).filter((d) => g.cats.includes(d.category)).length])), [docs]);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) await addDocumentFromFile(f, upCat === 'photo' && !f.type.startsWith('image/') ? 'other' : upCat, { itemId: upItem || null });
      toast(`Nahráno ${files.length} souborů`);
      setUploadOpen(false);
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };

  const linkText = (d: DocumentRecord) => [
    d.itemId && itemMap.get(d.itemId)?.name,
    d.serviceId && services.get(d.serviceId) && `Servis ${fmtDate(services.get(d.serviceId)!.date)}`,
    d.taskId && tasks.get(d.taskId)?.title,
  ].filter(Boolean).join(' · ');

  return (
    <Page>
      <PageHeader title="Dokumenty" subtitle={docs ? `${docs.length} souborů · ${fmtBytes(sum(docs.map((d) => d.size)))}` : undefined}
        actions={<button className="btn-primary hidden md:inline-flex" onClick={() => setUploadOpen(true)}><Upload size={17} /> Nahrát</button>} />

      <div className="space-y-2.5 mt-2">
        <SearchInput value={q} onChange={setQ} placeholder="Hledat dokument, položku, poznámku…" />
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
          {[{ key: 'all', label: 'Vše' }, ...DOC_GROUPS].map((g) => (
            <button key={g.key} onClick={() => setGroup(g.key)}
              className={cx('chip h-8 px-3 shrink-0 transition', group === g.key ? 'bg-ios-blue text-white' : 'bg-white text-ios-label shadow-card')}>
              {g.label}{g.key !== 'all' && counts[g.key] ? <span className="opacity-60">{counts[g.key]}</span> : null}
            </button>
          ))}
        </div>
        <div className="flex justify-end"><Segmented value={view} onChange={setView} options={[{ value: 'list', label: 'Seznam' }, { value: 'grid', label: 'Náhledy' }]} /></div>
      </div>

      <Section>
        {docs && docs.length === 0 ? (
          <Empty icon={<FileText size={24} />} title="Archiv dokumentace je prázdný" text="Nahrajte faktury, návody, revizní zprávy, projektovou dokumentaci a další dokumenty domu. Podporováno PDF, JPG, PNG a další formáty."
            action={<button className="btn-primary" onClick={() => setUploadOpen(true)}><Upload size={17} /> Nahrát dokument</button>} />
        ) : filtered.length === 0 ? <Empty title="Nic nenalezeno" /> : view === 'list' ? (
          <div className="card overflow-hidden divide-ios">
            {filtered.map((d) => (
              <div key={d.id} className="row-link" onClick={() => openStoredFile(d.fileId).catch((e) => toast(e.message, 'error'))}>
                {d.mime.startsWith('image/') ? <Thumb fileId={d.fileId} className="w-10 h-10 rounded-lg shrink-0" /> : (
                  <div className="w-10 h-10 rounded-lg bg-ios-red/10 text-ios-red flex items-center justify-center shrink-0 text-[10px] font-bold">{(d.mime.split('/')[1] ?? 'DOC').slice(0, 4).toUpperCase()}</div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] truncate">{d.name}</div>
                  <div className="text-[12px] text-ios-gray truncate">{[DOC_CATEGORY_LABELS[d.category], fmtDate(d.date), fmtBytes(d.size), linkText(d)].filter(Boolean).join(' · ')}</div>
                </div>
                <button className="btn-icon text-ios-gray" onClick={(e) => { e.stopPropagation(); setEdit(d); }}><Pencil size={16} /></button>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {filtered.map((d) => (
              <button key={d.id} className="card overflow-hidden text-left" onClick={() => setEdit(d)}>
                {d.mime.startsWith('image/') ? <Thumb fileId={d.fileId} className="w-full aspect-square" /> : (
                  <div className="w-full aspect-square bg-ios-gray6 flex items-center justify-center text-ios-gray">{d.mime.startsWith('image') ? <ImageIcon /> : <FileText size={30} />}</div>
                )}
                <div className="p-2 text-[12px] truncate">{d.name}</div>
              </button>
            ))}
          </div>
        )}
      </Section>

      <Fab onClick={() => setUploadOpen(true)}><Upload size={24} /></Fab>
      <Sheet open={uploadOpen} onClose={() => setUploadOpen(false)} title="Nahrát dokumenty"
        footer={<><button className="btn-secondary" onClick={() => setUploadOpen(false)}>Zrušit</button><button className="btn-primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} /> {busy ? 'Nahrávám…' : 'Vybrat soubory'}</button></>}>
        <div className="space-y-3">
          <Field label="Kategorie"><Select value={upCat} onChange={(v) => setUpCat(v as DocCategory)}>{Object.entries(DOC_CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Propojit s položkou inventáře (volitelně)">
            <Select value={upItem} onChange={setUpItem}><option value="">—</option>{items.filter((i) => !i.archived).sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
          </Field>
          <p className="text-[13px] text-ios-gray">Soubory se ukládají pouze v tomto zařízení. Propojení s údržbou nebo servisem nastavíte v úpravě dokumentu.</p>
          <input ref={input} type="file" multiple accept={ACCEPT_DOCS} hidden onChange={(e) => upload(e.target.files)} />
        </div>
      </Sheet>
      <DocEditSheet doc={edit} onClose={() => setEdit(null)} onArchive={async (d) => {
        if (await confirm({ title: 'Archivovat dokument?', message: 'Dokument bude přesunut do archivu, odkud jej lze obnovit nebo trvale smazat.', confirmLabel: 'Archivovat' })) { await setArchived('documents', d.id, true); setEdit(null); }
      }} />
    </Page>
  );
}
