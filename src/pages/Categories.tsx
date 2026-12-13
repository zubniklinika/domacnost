import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ColorPicker, Field, IconBadge, IconPicker, Page, PageHeader, Select, Sheet, TextInput, cx, useUI } from '../components/ui';
import { db } from '../db/db';
import type { Category } from '../db/types';
import { fmtMoney, nowIso } from '../lib/format';
import { useCategories, useItems } from '../lib/hooks';
import { totals } from '../lib/inventory';
import { deleteCategory, saveCategory, setArchived } from '../lib/repo';

export default function Categories() {
  const cats = useCategories();
  const items = useItems();
  const nav = useNavigate();
  const [edit, setEdit] = useState<Category | null | undefined>(undefined);
  const [parentFor, setParentFor] = useState<string | null>(null);
  const [reorder, setReorder] = useState(false);
  if (!cats || !items) return <Page><PageHeader title="Kategorie" back /></Page>;
  const top = cats.filter((c) => !c.parentId);

  const move = async (c: Category, dir: -1 | 1) => {
    const sibs = cats.filter((x) => (x.parentId ?? null) === (c.parentId ?? null));
    const i = sibs.findIndex((x) => x.id === c.id), j = i + dir;
    if (j < 0 || j >= sibs.length) return;
    [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
    await db.transaction('rw', db.categories, async () => { for (let k = 0; k < sibs.length; k++) await db.categories.update(sibs[k].id, { order: k, updatedAt: nowIso() }); });
  };

  const row = (c: Category, depth: number) => {
    const list = items.filter((i) => i.categoryId === c.id || i.subcategoryId === c.id);
    const t = totals(list);
    return (
      <div key={c.id} className="row-link" style={{ paddingLeft: 16 + depth * 28 }} onClick={() => !reorder && nav(`/inventar?kategorie=${c.id}`)}>
        <IconBadge icon={c.icon} color={c.color} size={depth ? 28 : 34} />
        <div className="flex-1 min-w-0">
          <div className="text-[15px] truncate">{c.name}</div>
          <div className="text-[12px] text-ios-gray">{t.count} položek{t.market ? ` · ${fmtMoney(t.market)}` : ''}</div>
        </div>
        {reorder ? (
          <div className="flex">
            <button className="btn-icon" onClick={(e) => { e.stopPropagation(); move(c, -1); }}><ArrowUp size={17} /></button>
            <button className="btn-icon" onClick={(e) => { e.stopPropagation(); move(c, 1); }}><ArrowDown size={17} /></button>
          </div>
        ) : (
          <>
            {!c.parentId && <button className="btn-icon text-ios-gray" title="Přidat podkategorii" onClick={(e) => { e.stopPropagation(); setParentFor(c.id); setEdit(null); }}><Plus size={17} /></button>}
            <button className="btn-icon text-ios-gray" onClick={(e) => { e.stopPropagation(); setParentFor(null); setEdit(c); }}><Pencil size={16} /></button>
          </>
        )}
      </div>
    );
  };

  return (
    <Page>
      <PageHeader back title="Kategorie" subtitle="Kategorie a podkategorie inventáře"
        actions={<>
          <button className={cx('btn-plain h-9 text-[14px]', reorder && 'bg-ios-blue/10')} onClick={() => setReorder(!reorder)}>{reorder ? 'Hotovo' : 'Pořadí'}</button>
          <button className="btn-primary" onClick={() => { setParentFor(null); setEdit(null); }}><Plus size={18} /> <span className="hidden sm:inline">Kategorie</span></button>
        </>} />
      <div className="card overflow-hidden divide-ios mt-4">
        {top.map((c) => [row(c, 0), ...cats.filter((s) => s.parentId === c.id).map((s) => row(s, 1))])}
      </div>
      <CategoryForm open={edit !== undefined} onClose={() => setEdit(undefined)} cat={edit ?? null} parentId={parentFor} all={cats} itemCount={(id) => items.filter((i) => i.categoryId === id || i.subcategoryId === id).length} />
    </Page>
  );
}

function CategoryForm({ open, onClose, cat, parentId, all, itemCount }: { open: boolean; onClose: () => void; cat: Category | null; parentId: string | null; all: Category[]; itemCount: (id: string) => number }) {
  const { toast, confirm } = useUI();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#007aff');
  const [icon, setIcon] = useState('package');
  const [parent, setParent] = useState('');
  const [moveTo, setMoveTo] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return;
    const p = parentId ? all.find((c) => c.id === parentId) : undefined;
    setName(cat?.name ?? ''); setColor(cat?.color ?? p?.color ?? '#007aff'); setIcon(cat?.icon ?? p?.icon ?? 'package');
    setParent(cat?.parentId ?? parentId ?? ''); setErr(''); setMoveTo('');
  }, [open, cat, parentId, all]);
  const hasSubs = !!cat && all.some((c) => c.parentId === cat.id);

  const save = async () => {
    if (!name.trim()) return setErr('Zadejte název');
    if (all.some((c) => c.id !== cat?.id && (c.parentId ?? '') === parent && c.name.toLowerCase() === name.trim().toLowerCase())) return setErr('Kategorie s tímto názvem už existuje');
    await saveCategory({ ...(cat ?? { order: all.length }), id: cat?.id, name: name.trim(), color, icon, parentId: parent || null });
    toast('Uloženo'); onClose();
  };
  const remove = async () => {
    if (!cat) return;
    const n = itemCount(cat.id);
    if (await confirm({ title: `Smazat kategorii „${cat.name}“?`, message: `${n} položek bude přeřazeno do zvolené kategorie${hasSubs ? '; podkategorie budou smazány' : ''}. Položky se nesmažou.`, confirmLabel: 'Smazat', danger: true })) {
      await deleteCategory(cat.id, moveTo || (cat.parentId ?? null));
      toast('Kategorie smazána'); onClose();
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={cat ? 'Upravit kategorii' : parent ? 'Nová podkategorie' : 'Nová kategorie'}
      footer={<>
        {cat && <button className="btn-danger mr-auto" onClick={remove}>Smazat</button>}
        {cat && <button className="btn-secondary" onClick={async () => { await setArchived('categories', cat.id, true); toast('Archivováno'); onClose(); }}>Archivovat</button>}
        <button className="btn-primary" onClick={save}>Uložit</button>
      </>}>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <IconBadge icon={icon} color={color} size={44} />
          <Field label="Název" error={err} className="flex-1"><TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        </div>
        <Field label="Nadřazená kategorie">
          <Select value={parent} onChange={setParent} disabled={hasSubs}>
            <option value="">— Hlavní kategorie —</option>
            {all.filter((c) => !c.parentId && c.id !== cat?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Barva"><ColorPicker value={color} onChange={setColor} /></Field>
        <Field label="Ikona"><IconPicker value={icon} onChange={setIcon} color={color} /></Field>
        {cat && (
          <Field label="Při smazání přeřadit položky do">
            <Select value={moveTo} onChange={setMoveTo}>
              <option value="">{cat.parentId ? '— Nadřazená kategorie —' : '— Bez kategorie —'}</option>
              {all.filter((c) => !c.parentId && c.id !== cat.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </Sheet>
  );
}
