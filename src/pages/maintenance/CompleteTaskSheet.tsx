import { Camera } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, MoneyInput, Sheet, TextArea, TextInput, useUI } from '../../components/ui';
import type { MaintenanceTask } from '../../db/types';
import { addDocumentFromFile } from '../../lib/files';
import { fmtDate, today } from '../../lib/format';
import { completeTask, saveService } from '../../lib/repo';
import { contactForTask, serviceTypeForTask } from '../../lib/service';
import { ContactSelect } from '../../components/ContactCard';
import { computeNextDue } from '../../lib/schedule';

export function CompleteTaskSheet({ task, onClose, people }: { task: MaintenanceTask | null; onClose: () => void; people?: string[] }) {
  const { toast } = useUI();
  const [date, setDate] = useState(today());
  const [activity, setActivity] = useState('');
  const [cost, setCost] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [person, setPerson] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [override, setOverride] = useState('');
  const [busy, setBusy] = useState(false);
  const [asService, setAsService] = useState(false);
  const [contactId, setContactId] = useState<string | null>(null);

  useEffect(() => {
    if (!task) return;
    setDate(today()); setActivity(task.title); setCost(task.estimatedCost ?? null); setNote('');
    setPerson(task.assignee ?? ''); setPhotos([]); setOverride('');
    setAsService(task.performer === 'firm'); setContactId(null);
    void contactForTask(task).then(setContactId);
  }, [task]);

  if (!task) return null;
  const computed = computeNextDue(date || today(), task.frequency, task.customInterval, task.customUnit);

  const submit = async () => {
    if (!date) return toast('Zadejte datum', 'error');
    if (!activity.trim()) return toast('Popište provedenou činnost', 'error');
    setBusy(true);
    try {
      const { logId, nextDue } = await completeTask(task.id, { date, activity: activity.trim(), cost, note, person, nextDueOverride: override || undefined });
      let serviceId: string | null = null;
      if (asService) {
        serviceId = await saveService({
          date, type: serviceTypeForTask(task.title), itemId: task.itemId ?? null, contactId, taskId: task.id,
          repair: activity.trim(), cost, note: note || undefined, nextServiceDate: override || nextDue || undefined,
        });
      }
      for (const p of photos) await addDocumentFromFile(p, 'photo', { taskId: task.id, taskLogId: logId, itemId: task.itemId ?? null, serviceId });
      toast(nextDue ? `Hotovo · další termín ${fmtDate(nextDue)}` : 'Úkol dokončen');
      onClose();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  return (
    <Sheet open={!!task} onClose={onClose} title="Zaznamenat provedení"
      footer={<><button className="btn-secondary" onClick={onClose}>Zrušit</button><button className="btn-primary" disabled={busy} onClick={submit}>Dokončit</button></>}>
      <div className="space-y-3">
        <div className="text-[15px] font-medium">{task.title}</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Datum provedení"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Náklady"><MoneyInput value={cost} onChange={setCost} /></Field>
        </div>
        <Field label="Provedená činnost"><TextInput value={activity} onChange={(e) => setActivity(e.target.value)} /></Field>
        <Field label="Odpovědná osoba"><TextInput value={person} onChange={(e) => setPerson(e.target.value)} list="people-list" /></Field>
        <datalist id="people-list">{(people ?? []).map((p) => <option key={p} value={p} />)}</datalist>
        <label className="card-pad bg-ios-gray6 shadow-none flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0 accent-ios-blue" checked={asService} onChange={(e) => setAsService(e.target.checked)} />
          <span className="min-w-0">
            <span className="block text-[15px] font-medium">Zapsat i do servisní historie</span>
            <span className="block text-[12px] text-ios-gray">Zásah firmy s náklady se uloží v Servisu (faktura, protokol).</span>
          </span>
        </label>
        {asService && <Field label="Servisní firma"><ContactSelect value={contactId} onChange={setContactId} /></Field>}
        <Field label="Poznámka"><TextArea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div>
          <label className="btn-secondary h-9 cursor-pointer"><Camera size={16} /> Fotografie
            <input type="file" accept="image/*" multiple hidden onChange={(e) => setPhotos([...photos, ...Array.from(e.target.files ?? [])])} />
          </label>
          {photos.length > 0 && <span className="text-[13px] text-ios-gray ml-2">{photos.length} vybráno</span>}
        </div>
        <div className="card-pad bg-ios-gray6 shadow-none">
          <div className="text-[14px]">Další termín: <b>{override ? fmtDate(override) : computed ? fmtDate(computed) : 'žádný (jednorázový úkol)'}</b></div>
          <Field label="Ručně nastavit jiný termín" className="mt-2"><TextInput type="date" value={override} onChange={(e) => setOverride(e.target.value)} /></Field>
        </div>
      </div>
    </Sheet>
  );
}
