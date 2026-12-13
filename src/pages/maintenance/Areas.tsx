import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '../../components/Attachments';
import { ContactSelect } from '../../components/ContactCard';
import { useMap } from '../../lib/hooks';
import { ColorPicker, Field, IconBadge, IconPicker, Page, PageHeader, Select, Sheet, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { MaintenanceArea } from '../../db/types';
import { archiveArea, areaTree, saveArea } from '../../lib/areas';

const ukoly = (n: number) => `${n} ${n === 1 ? 'úkol' : n >= 2 && n <= 4 ? 'úkoly' : 'úkolů'}`;

type Edit = Partial<MaintenanceArea> & { name: string; color: string; icon: string };

/** Správa oblastí údržby – oblast a podoblasti (Dům › Tepelné čerpadlo, Wellness › Sauna…). */
export default function Areas() {
  const areas = useLiveQuery(() => db.areas.toArray()) ?? [];
  const counts = useLiveQuery(async () => {
    const m = new Map<string, number>();
    for (const t of await db.tasks.filter((t) => !t.archived).toArray()) if (t.areaId) m.set(t.areaId, (m.get(t.areaId) ?? 0) + 1);
    return m;
  }) ?? new Map<string, number>();
  const tree = areaTree(areas);
  const contacts = useMap(useLiveQuery(() => db.contacts.toArray()));
  const { confirm, toast } = useUI();
  const [edit, setEdit] = useState<Edit | null>(null);

  const save = async () => {
    if (!edit || !edit.name.trim()) return toast('Zadejte název', 'error');
    await saveArea({ ...edit, name: edit.name.trim() });
    setEdit(null); toast('Uloženo');
  };
  const remove = async () => {
    if (!edit?.id) return;
    const n = counts.get(edit.id) ?? 0;
    const parent = edit.parentId ? areas.find((a) => a.id === edit.parentId)?.name : null;
    if (!(await confirm({ title: `Odstranit oblast „${edit.name}“?`, danger: true, confirmLabel: 'Odstranit',
      message: `${n ? `${n} úkolů se přesune ${parent ? `do oblasti „${parent}“` : 'mezi úkoly bez oblasti'}. ` : ''}Úkoly ani jejich historie se nesmažou.` }))) return;
    await archiveArea(edit.id);
    setEdit(null); toast('Oblast odstraněna');
  };
  const row = (a: MaintenanceArea, sub: boolean) => (
    <button key={a.id} className={`row-link w-full text-left ${sub ? 'pl-12' : ''}`} onClick={() => setEdit({ ...a })}>
      <IconBadge icon={a.icon} color={a.color} size={sub ? 26 : 32} />
      <span className="flex-1 min-w-0">
        <span className={`block truncate ${sub ? 'text-[15px]' : 'text-[16px] font-semibold'}`}>{a.name}</span>
        {a.contactId && contacts.get(a.contactId) && <span className="block text-[12px] text-ios-gray truncate">{contacts.get(a.contactId)!.name}</span>}
      </span>
      <span className="text-[13px] text-ios-gray shrink-0">{ukoly(counts.get(a.id) ?? 0)}</span>
    </button>
  );

  return (
    <Page>
      <PageHeader back="/udrzba" title="Oblasti údržby" subtitle="Oblasti a podoblasti, do kterých se dělí úkoly"
        actions={<button className="btn-primary" onClick={() => setEdit({ name: '', color: '#5856d6', icon: 'wrench', parentId: null })}><Plus size={18} /> Oblast</button>} />
      {tree.map(({ area, children }) => (
        <div key={area.id} className="card overflow-hidden divide-ios mt-3">
          {row(area, false)}
          {children.map((c) => row(c, true))}
          <button className="row-link w-full text-left pl-12 text-ios-blue text-[14px]" onClick={() => setEdit({ name: '', color: area.color, icon: area.icon, parentId: area.id })}>
            <Plus size={16} /> Podoblast v „{area.name}“
          </button>
        </div>
      ))}

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Upravit oblast' : edit?.parentId ? 'Nová podoblast' : 'Nová oblast'}
        footer={<>
          {edit?.id && <button className="btn-plain text-ios-red mr-auto" onClick={remove}>Odstranit</button>}
          <button className="btn-secondary" onClick={() => setEdit(null)}>Zrušit</button>
          <button className="btn-primary" onClick={save}>Uložit</button>
        </>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Název"><TextInput value={edit.name} autoFocus={!edit.id} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="např. Sauna, Bazén, Střecha" /></Field>
            <Field label="Patří do">
              <Select value={edit.parentId ?? ''} onChange={(v) => setEdit({ ...edit, parentId: v || null })}>
                <option value="">— Hlavní oblast —</option>
                {tree.filter(({ area }) => area.id !== edit.id && !(edit.id && tree.find((t) => t.area.id === edit.id)?.children.length)).map(({ area }) => <option key={area.id} value={area.id}>{area.name}</option>)}
              </Select>
            </Field>
            <Field label="Barva"><ColorPicker value={edit.color} onChange={(color) => setEdit({ ...edit, color })} /></Field>
            <Field label="Servisní firma" hint="Použije se u servisních úkolů v této oblasti, pokud nemají vlastní firmu">
              <ContactSelect value={edit.contactId} onChange={(v) => setEdit({ ...edit, contactId: v })} />
            </Field>
            <Field label="Ikona"><IconPicker value={edit.icon} color={edit.color} onChange={(icon) => setEdit({ ...edit, icon })} /></Field>
            {edit.id
              ? <Attachments links={{ areaId: edit.id }} title="Návody a dokumenty oblasti" categories={['manual', 'datasheet', 'project', 'revision', 'service', 'warranty', 'photo', 'other']} defaultCategory="manual" />
              : <div className="text-[13px] text-ios-gray">Návody a dokumenty přidáte po uložení oblasti.</div>}
          </div>
        )}
      </Sheet>
    </Page>
  );
}
