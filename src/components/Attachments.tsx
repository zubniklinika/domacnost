import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, FileText, Image as ImageIcon, Paperclip, Pencil, Archive, Star, Download } from 'lucide-react';
import { useRef, useState } from 'react';
import { db } from '../db/db';
import type { DocCategory, DocumentRecord } from '../db/types';
import { addDocumentFromFile, downloadBlob, openStoredFile, type AttachLinks } from '../lib/files';
import { fmtBytes, fmtDate } from '../lib/format';
import { useFileUrl } from '../lib/hooks';
import { DOC_CATEGORY_LABELS } from '../lib/labels';
import { setArchived, updateDocument } from '../lib/repo';
import { Field, Section, Select, Sheet, TextArea, TextInput, cx, useUI } from './ui';

export const ACCEPT_DOCS = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.gif,.doc,.docx,.xls,.xlsx,.odt,.ods,.txt,.csv,.zip,image/*,application/pdf';

export function Thumb({ fileId, className, alt = '' }: { fileId?: string | null; className?: string; alt?: string }) {
  const url = useFileUrl(fileId);
  if (!url) return <div className={cx('bg-ios-gray6 flex items-center justify-center text-ios-gray3', className)}><ImageIcon size={22} /></div>;
  return <img src={url} alt={alt} className={cx('object-cover', className)} loading="lazy" />;
}

function linkFilter(links: AttachLinks) {
  return (d: DocumentRecord) =>
    !d.archived &&
    (!links.itemId || d.itemId === links.itemId) &&
    (!links.taskId || d.taskId === links.taskId) &&
    (!links.taskLogId || d.taskLogId === links.taskLogId) &&
    (!links.serviceId || d.serviceId === links.serviceId) &&
    (!links.roomId || d.roomId === links.roomId) &&
    (!links.areaId || d.areaId === links.areaId);
}

async function queryDocs(links: AttachLinks): Promise<DocumentRecord[]> {
  const [key, val] = (Object.entries(links).find(([, v]) => !!v) ?? []) as [keyof AttachLinks, string];
  if (!key) return [];
  return (await db.documents.where(key).equals(val).toArray()).filter(linkFilter(links)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

/** Fotografie + dokumenty navázané na záznam (položku, úkol, servis…). */
export function Attachments({ links, categories, defaultCategory = 'other', coverId, onSetCover, title = 'Přílohy' }: {
  links: AttachLinks; categories: DocCategory[]; defaultCategory?: DocCategory;
  coverId?: string | null; onSetCover?: (docId: string) => void; title?: string;
}) {
  const docs = useLiveQuery(() => queryDocs(links), [JSON.stringify(links)]) ?? [];
  const photos = docs.filter((d) => d.category === 'photo' && d.mime.startsWith('image/'));
  const files = docs.filter((d) => !(d.category === 'photo' && d.mime.startsWith('image/')));
  const { toast, confirm } = useUI();
  const photoInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const [docCat, setDocCat] = useState<DocCategory>(defaultCategory === 'photo' ? categories.find((c) => c !== 'photo') ?? 'other' : defaultCategory);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<DocumentRecord | null>(null);
  const [preview, setPreview] = useState<DocumentRecord | null>(null);

  const upload = async (list: FileList | null, category: DocCategory) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) {
        const cat: DocCategory = category === 'photo' && !f.type.startsWith('image/') ? 'other' : category;
        await addDocumentFromFile(f, cat, links);
      }
      toast(list.length === 1 ? 'Soubor uložen' : `Uloženo ${list.length} souborů`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (photoInput.current) photoInput.current.value = '';
      if (docInput.current) docInput.current.value = '';
    }
  };

  const archive = async (d: DocumentRecord) => {
    if (await confirm({ title: 'Odebrat přílohu?', message: `„${d.name}“ bude přesunuta do archivu. Odtud ji lze obnovit nebo trvale smazat.`, confirmLabel: 'Archivovat', danger: true })) {
      await setArchived('documents', d.id, true);
      setEdit(null); setPreview(null);
    }
  };

  const otherCats = categories.filter((c) => c !== 'photo');

  return (
    <Section title={title}>
      <div className="card p-3">
        {categories.includes('photo') && (
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 mb-3">
            {photos.map((p) => (
              <button key={p.id} onClick={() => setPreview(p)} className="relative aspect-square rounded-xl overflow-hidden">
                <Thumb fileId={p.fileId} className="w-full h-full" />
                {coverId === p.id && <span className="absolute top-1 left-1 bg-white/90 rounded-full p-1"><Star size={12} className="text-ios-orange fill-ios-orange" /></span>}
              </button>
            ))}
            <button disabled={busy} onClick={() => photoInput.current?.click()} className="aspect-square rounded-xl border-2 border-dashed border-ios-gray5 text-ios-blue flex flex-col items-center justify-center gap-1 text-[12px] hover:bg-ios-gray6">
              <Camera size={22} /> Fotografie
            </button>
            <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files, 'photo')} />
          </div>
        )}
        {files.length > 0 && (
          <div className="divide-ios -mx-3 border-t border-ios-sep">
            {files.map((d) => (
              <div key={d.id} className="row-link" onClick={() => openStoredFile(d.fileId).catch((e) => toast(e.message, 'error'))}>
                <div className="w-8 h-8 rounded-lg bg-ios-gray6 flex items-center justify-center text-ios-blue shrink-0">
                  {d.mime.startsWith('image/') ? <ImageIcon size={17} /> : <FileText size={17} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] truncate">{d.name}</div>
                  <div className="text-[12px] text-ios-gray">{DOC_CATEGORY_LABELS[d.category]} · {fmtDate(d.date)} · {fmtBytes(d.size)}</div>
                </div>
                <button className="btn-icon" onClick={(e) => { e.stopPropagation(); setEdit(d); }} aria-label="Upravit"><Pencil size={16} /></button>
              </div>
            ))}
          </div>
        )}
        {otherCats.length > 0 && (
          <div className={cx('flex flex-wrap items-center gap-2', files.length > 0 && 'pt-3 border-t border-ios-sep')}>
            <Select value={docCat} onChange={(v) => setDocCat(v as DocCategory)} className="w-auto flex-1 min-w-[160px] h-9">
              {otherCats.map((c) => <option key={c} value={c}>{DOC_CATEGORY_LABELS[c]}</option>)}
            </Select>
            <button className="btn-secondary h-9" disabled={busy} onClick={() => docInput.current?.click()}>
              <Paperclip size={16} /> {busy ? 'Ukládám…' : 'Přidat dokument'}
            </button>
            <input ref={docInput} type="file" accept={ACCEPT_DOCS} multiple hidden onChange={(e) => upload(e.target.files, docCat)} />
          </div>
        )}
      </div>

      <PhotoPreview doc={preview} onClose={() => setPreview(null)} onArchive={archive} onSetCover={onSetCover} isCover={preview?.id === coverId} onEdit={(d) => { setPreview(null); setEdit(d); }} />
      <DocEditSheet doc={edit} onClose={() => setEdit(null)} onArchive={archive} />
    </Section>
  );
}

function PhotoPreview({ doc, onClose, onArchive, onSetCover, isCover, onEdit }: {
  doc: DocumentRecord | null; onClose: () => void; onArchive: (d: DocumentRecord) => void;
  onSetCover?: (id: string) => void; isCover: boolean; onEdit: (d: DocumentRecord) => void;
}) {
  const url = useFileUrl(doc?.fileId);
  return (
    <Sheet open={!!doc} onClose={onClose} title={doc?.name} wide
      footer={doc && <>
        <button className="btn-danger mr-auto" onClick={() => onArchive(doc)}><Archive size={16} /> Odebrat</button>
        <button className="btn-secondary" onClick={() => onEdit(doc)}><Pencil size={16} /></button>
        <button className="btn-secondary" onClick={async () => { const f = await db.files.get(doc.fileId); if (f) downloadBlob(f.blob, f.name); }}><Download size={16} /></button>
        {onSetCover && <button className="btn-primary" disabled={isCover} onClick={() => { onSetCover(doc.id); onClose(); }}><Star size={16} /> Titulní</button>}
      </>}>
      {url && <img src={url} className="w-full rounded-xl max-h-[65vh] object-contain bg-black/5" alt="" />}
      {doc?.note && <p className="mt-3 text-[14px] text-ios-gray">{doc.note}</p>}
    </Sheet>
  );
}

export function DocEditSheet({ doc, onClose, onArchive }: { doc: DocumentRecord | null; onClose: () => void; onArchive?: (d: DocumentRecord) => void }) {
  return (
    <Sheet open={!!doc} onClose={onClose} title="Upravit dokument">
      {doc && <DocEditForm key={doc.id} doc={doc} onClose={onClose} onArchive={onArchive} />}
    </Sheet>
  );
}

function DocEditForm({ doc, onClose, onArchive }: { doc: DocumentRecord; onClose: () => void; onArchive?: (d: DocumentRecord) => void }) {
  const [name, setName] = useState(doc.name);
  const [category, setCategory] = useState(doc.category);
  const [date, setDate] = useState(doc.date ?? '');
  const [note, setNote] = useState(doc.note ?? '');
  const [itemId, setItemId] = useState(doc.itemId ?? '');
  const [serviceId, setServiceId] = useState(doc.serviceId ?? '');
  const [taskId, setTaskId] = useState(doc.taskId ?? '');
  const [roomId, setRoomId] = useState(doc.roomId ?? '');
  const items = useLiveQuery(() => db.items.filter((i) => !i.archived).toArray()) ?? [];
  const tasks = useLiveQuery(() => db.tasks.filter((i) => !i.archived).toArray()) ?? [];
  const services = useLiveQuery(() => db.services.filter((i) => !i.archived).toArray()) ?? [];
  const rooms = useLiveQuery(() => db.rooms.filter((i) => !i.archived).toArray()) ?? [];
  const { toast } = useUI();
  const save = async () => {
    if (!name.trim()) return toast('Zadejte název', 'error');
    await updateDocument(doc.id, { name: name.trim(), category, date: date || undefined, note, itemId: itemId || null, serviceId: serviceId || null, taskId: taskId || null, roomId: roomId || null });
    toast('Uloženo');
    onClose();
  };
  return (
    <div className="space-y-3">
      <Field label="Název"><TextInput value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kategorie">
          <Select value={category} onChange={(v) => setCategory(v as DocCategory)}>
            {Object.entries(DOC_CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Datum"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Propojení s položkou inventáře">
        <Select value={itemId} onChange={setItemId}><option value="">—</option>{items.sort((a, b) => a.name.localeCompare(b.name, 'cs')).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
      </Field>
      <Field label="Propojení s úkolem údržby">
        <Select value={taskId} onChange={setTaskId}><option value="">—</option>{tasks.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</Select>
      </Field>
      <Field label="Propojení se servisním záznamem">
        <Select value={serviceId} onChange={setServiceId}><option value="">—</option>{services.sort((a, b) => b.date.localeCompare(a.date)).map((s) => <option key={s.id} value={s.id}>{fmtDate(s.date)} – {items.find((i) => i.id === s.itemId)?.name ?? 'Bez zařízení'}</option>)}</Select>
      </Field>
      <Field label="Místnost">
        <Select value={roomId} onChange={setRoomId}><option value="">—</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
      </Field>
      <Field label="Poznámka"><TextArea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="flex gap-2 pt-2">
        {onArchive && <button className="btn-danger mr-auto" onClick={() => onArchive(doc)}><Archive size={16} /> Archivovat</button>}
        <button className="btn-secondary" onClick={() => openStoredFile(doc.fileId)}>Otevřít</button>
        <button className="btn-primary" onClick={save}>Uložit</button>
      </div>
    </div>
  );
}
