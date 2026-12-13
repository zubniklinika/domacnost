import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, ArchiveRestore, BookOpen, CheckCircle2, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Attachments, Thumb } from '../../components/Attachments';
import { ContactCard } from '../../components/ContactCard';
import { Badge, KeyVal, List, Page, PageHeader, Row, Section, useUI } from '../../components/ui';
import { db } from '../../db/db';
import { fmtDate, fmtMoney, fmtRelative, sum } from '../../lib/format';
import { roomPath, useMap, useRooms, useCategories } from '../../lib/hooks';
import { FREQUENCY_LABELS, TASK_STATUS_LABELS, UNIT_LABELS } from '../../lib/labels';
import { deleteTaskLog, hardDeleteTask, saveTask, setArchived } from '../../lib/repo';
import { dueBucket } from '../../lib/schedule';
import { areaPath } from '../../lib/areas';
import { openStoredFile } from '../../lib/files';
import { DOC_CATEGORY_LABELS } from '../../lib/labels';
import { effectiveContact, relatedDocs } from '../../lib/service';
import { CompleteTaskSheet } from './CompleteTaskSheet';
import { SEASONS, seasonText } from '../../lib/seasons';

export const BUCKET_COLORS = { overdue: '#ff3b30', today: '#ff9500', week: '#007aff', month: '#5856d6', later: '#8e8e93', nodate: '#8e8e93', done: '#34c759', paused: '#8e8e93' };

export default function TaskDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const task = useLiveQuery(async () => (await db.tasks.get(id)) ?? null, [id]);
  const item = useLiveQuery(() => (task?.itemId ? db.items.get(task.itemId) : undefined), [task?.itemId]);
  const logs = useLiveQuery(() => db.taskLogs.where('taskId').equals(id).reverse().sortBy('date'), [id]) ?? [];
  const logPhotos = useLiveQuery(() => db.documents.where('taskId').equals(id).filter((d) => !!d.taskLogId && !d.archived).toArray(), [id]) ?? [];
  const rooms = useRooms(); const roomMap = useMap(rooms);
  const catMap = useMap(useCategories());
  const areaMap = useMap(useLiveQuery(() => db.areas.toArray()));
  const contactMap = useMap(useLiveQuery(() => db.contacts.toArray()));
  const docs = useLiveQuery(() => (task ? relatedDocs(task) : []), [task?.itemId, task?.areaId]) ?? [];
  const [completing, setCompleting] = useState(false);

  if (task === undefined) return <Page><PageHeader title="" back="/udrzba" /></Page>;
  if (!task) return <Page><PageHeader title="Úkol nenalezen" back="/udrzba" /></Page>;
  const b = dueBucket(task);
  const checks = SEASONS.filter((se) => task.checklists?.includes(se.key));
  const firm = effectiveContact(task, item, areaMap, contactMap);
  const freq = task.frequency === 'custom' ? `Každých ${task.customInterval} ${UNIT_LABELS[task.customUnit ?? 'days']}` : FREQUENCY_LABELS[task.frequency];

  return (
    <Page>
      <PageHeader back title={task.title}
        subtitle={<span className="inline-flex gap-1.5 flex-wrap">
          <Badge color={BUCKET_COLORS[b]}>{task.status === 'active' ? fmtRelative(task.nextDue) : TASK_STATUS_LABELS[task.status]}</Badge>
          <Badge color="#8e8e93">{freq}</Badge>
          {checks.map((se) => <Badge key={se.key} color={se.color}>{se.name}</Badge>)}
          {task.performer === 'firm' ? <Badge color="#5856d6">Servisní firma</Badge> : null}
          {task.archived ? <Badge color="#ff9500">Archivováno</Badge> : null}
        </span>}
        actions={<button className="btn-secondary" onClick={() => nav(`/udrzba/${task.id}/upravit`)}><Pencil size={16} /> <span className="hidden sm:inline">Upravit</span></button>} />

      {task.status !== 'paused' && !task.archived && (
        <button className="btn-primary w-full sm:w-auto mt-3 h-11" onClick={() => setCompleting(true)}><CheckCircle2 size={18} /> Označit jako provedené</button>
      )}

      {task.description && <div className="card-pad mt-4 whitespace-pre-wrap text-[15px]">{task.description}</div>}

      {firm && (
        <Section title={task.performer === 'firm' ? 'Kdo provádí' : 'Servisní firma'}>
          <ContactCard contact={firm.contact} note={firm.source !== 'úkol' ? `firma ${firm.source === 'zařízení' ? 'zařízení' : 'oblasti'}` : undefined} subject={task.title} />
        </Section>
      )}
      {!firm && task.performer === 'firm' && (
        <Section title="Kdo provádí">
          <div className="card-pad text-[14px] text-ios-gray">Servisní firma zatím není určena. <button className="text-ios-blue" onClick={() => nav(`/udrzba/${task.id}/upravit`)}>Vybrat firmu</button></div>
        </Section>
      )}

      {docs.length > 0 && (
        <Section title={`Návody a dokumenty (${docs.length})`}>
          <List>
            {docs.map((d) => (
              <Row key={d.id} icon={<BookOpen size={16} />} iconColor={d.category === 'manual' ? '#ff9500' : '#8e8e93'} title={<span className="block truncate">{d.name}</span>}
                subtitle={`${DOC_CATEGORY_LABELS[d.category]} · ${d.from}`} onClick={() => d.fileId && openStoredFile(d.fileId).catch((e) => toast((e as Error).message, 'error'))} />
            ))}
          </List>
        </Section>
      )}

      <Section title="Detail">
        <List>
          <KeyVal label="Zařízení" value={item ? <button className="text-ios-blue" onClick={() => nav(`/inventar/${item.id}`)}>{item.name}</button> : null} />
          <KeyVal label="Oblast" value={areaPath(task.areaId, areaMap) || task.area} />
          <KeyVal label="Místnost" value={roomPath(task.roomId, roomMap)} />
          <KeyVal label="Kategorie" value={task.categoryId ? catMap.get(task.categoryId)?.name : null} />
          <KeyVal label="Frekvence" value={task.fixedDates?.length ? `Pevné termíny: ${task.fixedDates.map((d) => `${Number(d.slice(3))}. ${Number(d.slice(0, 2))}.`).join(', ')}` : freq} />
          <KeyVal label="Sezóna" value={seasonText(task.seasonFrom, task.seasonTo) || null} />
          <KeyVal label="Checklist" value={checks.length ? checks.map((se) => <button key={se.key} className="text-ios-blue mr-3" onClick={() => nav(`/udrzba/sezona/${se.key}`)}>{se.name}</button>) : null} />
          <KeyVal label="Poslední provedení" value={task.lastDone && fmtDate(task.lastDone)} />
          <KeyVal label="Další provedení" value={task.nextDue ? fmtDate(task.nextDue) : 'Bez termínu'} />
          <KeyVal label="Odpovědná osoba" value={task.assignee} />
          <KeyVal label="Předpokládané náklady" value={task.estimatedCost != null && fmtMoney(task.estimatedCost)} />
          <KeyVal label="Skutečné náklady (poslední)" value={task.actualCost != null && fmtMoney(task.actualCost)} />
          <KeyVal label="Náklady celkem" value={fmtMoney(sum(logs.map((l) => l.cost)))} />
        </List>
        {task.notes && <div className="card-pad mt-3 whitespace-pre-wrap text-[15px]">{task.notes}</div>}
      </Section>

      <Section title={`Historie provedení (${logs.length})`}>
        {logs.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Úkol zatím nebyl proveden.</div> : (
          <List>
            {logs.map((l) => (
              <div key={l.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={18} className="text-ios-green mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px]">{l.activity}</div>
                    <div className="text-[12px] text-ios-gray">{fmtDate(l.date)}{l.person ? ` · ${l.person}` : ''}</div>
                    {l.note && <div className="text-[14px] mt-1 whitespace-pre-wrap">{l.note}</div>}
                    {logPhotos.some((p) => p.taskLogId === l.id) && (
                      <div className="flex gap-1.5 mt-2">{logPhotos.filter((p) => p.taskLogId === l.id && p.mime.startsWith('image/')).map((p) => <Thumb key={p.id} fileId={p.fileId} className="w-14 h-14 rounded-lg" />)}</div>
                    )}
                  </div>
                  <div className="text-[14px] shrink-0">{l.cost != null ? fmtMoney(l.cost) : ''}</div>
                  <button className="btn-icon w-7 h-7 text-ios-gray3" onClick={async () => {
                    if (await confirm({ title: 'Smazat záznam z historie?', message: 'Termíny úkolu se nezmění. Fotografie zůstanou v archivu dokumentů.', danger: true, confirmLabel: 'Smazat', requireText: 'SMAZAT' })) await deleteTaskLog(l.id);
                  }}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </List>
        )}
      </Section>

      <Attachments links={{ taskId: task.id }} title="Fotografie a dokumenty" categories={['photo', 'service', 'revision', 'invoice', 'manual', 'other']} defaultCategory="service" />

      <Section title="Správa">
        <div className="card-pad flex flex-wrap gap-2">
          {task.status === 'paused'
            ? <button className="btn-secondary" onClick={() => saveTask({ ...task, status: 'active' })}><Play size={16} /> Obnovit plán</button>
            : task.status === 'active' && <button className="btn-secondary" onClick={() => saveTask({ ...task, status: 'paused' })}><Pause size={16} /> Pozastavit</button>}
          {task.archived ? (
            <>
              <button className="btn-secondary" onClick={() => setArchived('tasks', task.id, false)}><ArchiveRestore size={16} /> Obnovit</button>
              <button className="btn-danger" onClick={async () => {
                if (await confirm({ title: 'Trvale smazat úkol?', message: 'Smaže se úkol i celá historie jeho provedení. Akci nelze vrátit.', danger: true, confirmLabel: 'Trvale smazat', requireText: 'SMAZAT' })) { await hardDeleteTask(task.id); nav('/udrzba', { replace: true }); }
              }}><Trash2 size={16} /> Trvale smazat</button>
            </>
          ) : (
            <button className="btn-danger" onClick={async () => {
              if (await confirm({ title: 'Archivovat úkol?', message: 'Úkol se přestane zobrazovat, historie provedení zůstane zachována.', confirmLabel: 'Archivovat' })) { await setArchived('tasks', task.id, true); toast('Archivováno'); }
            }}><Archive size={16} /> Archivovat</button>
          )}
        </div>
      </Section>
      <CompleteTaskSheet task={completing ? task : null} onClose={() => setCompleting(false)} />
    </Page>
  );
}
