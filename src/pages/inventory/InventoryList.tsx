import { Boxes, CheckSquare, Filter, LayoutGrid, List as ListIcon, MoveRight, Plus, Tags, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Fab } from '../../components/Layout';
import { Badge, Empty, Field, IconBadge, List, Page, PageHeader, SearchInput, Section, Segmented, Select, Sheet, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { Item } from '../../db/types';
import { fmtMoney, nowIso, today } from '../../lib/format';
import { roomDescendants, roomPath, useCategories, useItems, useMap, useRooms } from '../../lib/hooks';
import { filterItems, sortItems, totals, type SortKey } from '../../lib/inventory';
import { CONDITION_LABELS } from '../../lib/labels';
import { logActivity, moveItems } from '../../lib/repo';
import { ItemCardTile, ItemRow } from './ItemCard';

type Mode = 'all' | 'rooms' | 'categories';

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Název' },
  { value: 'updatedAt', label: 'Naposledy upraveno' },
  { value: 'purchaseDate', label: 'Datum pořízení' },
  { value: 'purchasePrice', label: 'Pořizovací cena' },
  { value: 'marketValue', label: 'Aktuální hodnota' },
  { value: 'room', label: 'Místnost' },
  { value: 'category', label: 'Kategorie' },
];

export default function InventoryList() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const items = useItems();
  const rooms = useRooms();
  const cats = useCategories();
  const roomMap = useMap(rooms);
  const catMap = useMap(cats);
  const { toast } = useUI();

  const mode = (params.get('podle') as Mode) || 'all';
  const view = (localStorage.getItem('inv.view') as 'list' | 'cards') || 'list';
  const [viewState, setViewState] = useState<'list' | 'cards'>(view);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [sort, setSort] = useState<SortKey>((localStorage.getItem('inv.sort') as SortKey) || 'name');
  const [dir, setDir] = useState<1 | -1>(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const roomFilter = params.get('mistnost');
  const catFilter = params.get('kategorie');
  const condFilter = params.get('stav');
  const warrantyFilter = params.get('zaruka') as 'active' | 'expiring' | 'expired' | null;
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<'room' | 'category' | null>(null);
  const [bulkTarget, setBulkTarget] = useState('');

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };

  const filtered = useMemo(() => {
    if (!items || !rooms) return [];
    const roomIds = roomFilter ? roomDescendants(roomFilter, rooms) : null;
    const f = filterItems(items, { q, roomIds, categoryId: catFilter, condition: condFilter, warranty: warrantyFilter }, roomMap, catMap, today());
    return sortItems(f, sort, dir, roomMap, catMap);
  }, [items, rooms, q, roomFilter, catFilter, condFilter, warrantyFilter, sort, dir, roomMap, catMap]);

  const groups = useMemo(() => {
    if (mode === 'all') return [{ key: 'all', title: null as string | null, color: undefined as string | undefined, icon: undefined as string | undefined, items: filtered }];
    const m = new Map<string, Item[]>();
    for (const i of filtered) {
      const k = (mode === 'rooms' ? i.roomId : i.categoryId) ?? '_none';
      m.set(k, [...(m.get(k) ?? []), i]);
    }
    const order = mode === 'rooms' ? (rooms ?? []).map((r) => r.id) : (cats ?? []).filter((c) => !c.parentId).map((c) => c.id);
    return [...m.entries()]
      .sort(([a], [b]) => (order.indexOf(a) === -1 ? 999 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 999 : order.indexOf(b)))
      .map(([k, list]) => {
        const r = mode === 'rooms' ? roomMap.get(k) : undefined;
        const c = mode === 'categories' ? catMap.get(k) : undefined;
        return {
          key: k,
          title: k === '_none' ? (mode === 'rooms' ? 'Bez místnosti' : 'Bez kategorie') : mode === 'rooms' ? roomPath(k, roomMap) : c?.name ?? '?',
          color: r?.color ?? c?.color, icon: r?.icon ?? c?.icon, items: list,
        };
      });
  }, [filtered, mode, rooms, cats, roomMap, catMap]);

  const t = totals(filtered);
  const activeFilters = [roomFilter, catFilter, condFilter, warrantyFilter].filter(Boolean).length;

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const applyBulk = async () => {
    const ids = [...selected];
    if (bulk === 'room') await moveItems(ids, bulkTarget || null);
    if (bulk === 'category') {
      const c = catMap.get(bulkTarget);
      const parent = c?.parentId ?? (bulkTarget || null);
      const sub = c?.parentId ? c.id : null;
      await db.items.where('id').anyOf(ids).modify({ categoryId: parent, subcategoryId: sub, updatedAt: nowIso() });
      await logActivity('item', `Změněna kategorie u ${ids.length} položek na „${c?.name ?? 'bez kategorie'}“`);
    }
    toast(`Upraveno ${ids.length} položek`);
    setBulk(null); setSelecting(false); setSelected(new Set());
  };

  return (
    <Page>
      <PageHeader title="Inventář" subtitle={items ? `${t.count} položek · ${fmtMoney(t.market)} aktuální hodnota` : undefined}
        actions={<>
          <button className="btn-icon" title="Vybrat více" onClick={() => { setSelecting(!selecting); setSelected(new Set()); }}><CheckSquare size={20} /></button>
          <button className="btn-icon" title="Kategorie" onClick={() => nav('/kategorie')}><Tags size={20} /></button>
          <button className="btn-primary hidden md:inline-flex" onClick={() => nav('/inventar/nova')}><Plus size={18} /> Nová položka</button>
        </>} />

      <div className="space-y-2.5 mt-2">
        <SearchInput value={q} onChange={setQ} placeholder="Název, značka, model, výrobní číslo, místnost…" />
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={mode} onChange={(v) => setParam('podle', v === 'all' ? null : v)}
            options={[{ value: 'all', label: 'Vše' }, { value: 'rooms', label: 'Podle místností' }, { value: 'categories', label: 'Podle kategorií' }]} />
          <div className="flex items-center gap-1 ml-auto">
            <button className="btn-secondary h-8 px-3 text-[13px]" onClick={() => setFiltersOpen(true)}>
              <Filter size={15} /> Filtr{activeFilters ? ` (${activeFilters})` : ''}
            </button>
            <Segmented value={viewState} onChange={(v) => { setViewState(v); localStorage.setItem('inv.view', v); }}
              options={[{ value: 'list', label: <ListIcon size={16} /> }, { value: 'cards', label: <LayoutGrid size={16} /> }]} />
          </div>
        </div>
        {activeFilters > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {roomFilter && <FilterChip label={`Místnost: ${roomPath(roomFilter, roomMap)}`} onClear={() => setParam('mistnost', null)} />}
            {catFilter && <FilterChip label={`Kategorie: ${catMap.get(catFilter)?.name ?? '?'}`} onClear={() => setParam('kategorie', null)} />}
            {condFilter && <FilterChip label={`Stav: ${CONDITION_LABELS[condFilter as keyof typeof CONDITION_LABELS]}`} onClear={() => setParam('stav', null)} />}
            {warrantyFilter && <FilterChip label={`Záruka: ${{ active: 'platná', expiring: 'brzy končí', expired: 'skončila' }[warrantyFilter]}`} onClear={() => setParam('zaruka', null)} />}
          </div>
        )}
      </div>

      {selecting && (
        <div className="sticky top-2 z-20 mt-3 card-pad flex flex-wrap items-center gap-2 border border-ios-blue/30">
          <span className="text-[14px] font-medium">Vybráno: {selected.size}</span>
          <button className="btn-plain h-8 text-[14px]" onClick={() => setSelected(new Set(filtered.map((i) => i.id)))}>Vybrat vše</button>
          <div className="ml-auto flex gap-2">
            <button className="btn-secondary h-8 text-[14px]" disabled={!selected.size} onClick={() => { setBulkTarget(''); setBulk('room'); }}><MoveRight size={15} /> Přesunout</button>
            <button className="btn-secondary h-8 text-[14px]" disabled={!selected.size} onClick={() => { setBulkTarget(''); setBulk('category'); }}><Tags size={15} /> Kategorie</button>
            <button className="btn-icon" onClick={() => setSelecting(false)}><X size={18} /></button>
          </div>
        </div>
      )}

      {items && items.length === 0 ? (
        <div className="mt-6">
          <Empty icon={<Boxes size={24} />} title="Inventář je prázdný" text="Přidejte první položku, nebo na přehledu předvyplňte výchozí zařízení domu."
            action={<button className="btn-primary" onClick={() => nav('/inventar/nova')}><Plus size={18} /> Nová položka</button>} />
        </div>
      ) : filtered.length === 0 && items ? (
        <div className="mt-6"><Empty title="Nic nenalezeno" text="Zkuste upravit hledání nebo filtry." /></div>
      ) : (
        groups.map((g) => (
          <Section key={g.key} title={g.title ? (
            <span className="inline-flex items-center gap-2 normal-case tracking-normal text-[14px] text-ios-label font-semibold">
              {g.icon && <IconBadge icon={g.icon} color={g.color} size={22} />} {g.title}
              <span className="text-ios-gray font-normal">· {g.items.length} · {fmtMoney(totals(g.items).market)}</span>
            </span>
          ) : undefined}>
            {viewState === 'cards' && !selecting ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {g.items.map((i) => <ItemCardTile key={i.id} item={i} rooms={roomMap} cats={catMap} />)}
              </div>
            ) : (
              <List>{g.items.map((i) => <ItemRow key={i.id} item={i} rooms={roomMap} cats={catMap} selectable={selecting} selected={selected.has(i.id)} onToggle={() => toggle(i.id)} />)}</List>
            )}
          </Section>
        ))
      )}

      {filtered.length > 0 && (
        <div className="mt-6 grid grid-cols-3 gap-2 text-center">
          <div className="card-pad py-3"><div className="text-[11px] text-ios-gray">Pořizovací</div><div className="font-semibold text-[15px]">{fmtMoney(t.purchase)}</div></div>
          <div className="card-pad py-3"><div className="text-[11px] text-ios-gray">Tržní</div><div className="font-semibold text-[15px]">{fmtMoney(t.market)}</div></div>
          <div className="card-pad py-3"><div className="text-[11px] text-ios-gray">Reprodukční</div><div className="font-semibold text-[15px]">{fmtMoney(t.replacement)}</div></div>
        </div>
      )}

      <Fab onClick={() => nav('/inventar/nova')}><Plus size={26} /></Fab>

      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filtr a řazení"
        footer={<>
          <button className="btn-secondary mr-auto" onClick={() => { const p = new URLSearchParams(params); ['mistnost', 'kategorie', 'stav', 'zaruka'].forEach((k) => p.delete(k)); setParams(p, { replace: true }); }}>Zrušit filtry</button>
          <button className="btn-primary" onClick={() => setFiltersOpen(false)}>Hotovo</button>
        </>}>
        <div className="space-y-3">
          <Field label="Místnost (včetně podřízených prostor)">
            <Select value={roomFilter ?? ''} onChange={(v) => setParam('mistnost', v || null)}>
              <option value="">Všechny</option>
              {(rooms ?? []).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}
            </Select>
          </Field>
          <Field label="Kategorie">
            <Select value={catFilter ?? ''} onChange={(v) => setParam('kategorie', v || null)}>
              <option value="">Všechny</option>
              {(cats ?? []).filter((c) => !c.parentId).map((c) => [
                <option key={c.id} value={c.id}>{c.name}</option>,
                ...(cats ?? []).filter((s) => s.parentId === c.id).map((s) => <option key={s.id} value={s.id}>   › {s.name}</option>),
              ])}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Stav">
              <Select value={condFilter ?? ''} onChange={(v) => setParam('stav', v || null)}>
                <option value="">Jakýkoli</option>
                {Object.entries(CONDITION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Záruka">
              <Select value={warrantyFilter ?? ''} onChange={(v) => setParam('zaruka', v || null)}>
                <option value="">Jakákoli</option>
                <option value="active">Platná</option>
                <option value="expiring">Končí do 60 dní</option>
                <option value="expired">Skončila</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Řadit podle">
              <Select value={sort} onChange={(v) => { setSort(v as SortKey); localStorage.setItem('inv.sort', v); }}>
                {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </Select>
            </Field>
            <Field label="Směr">
              <Select value={String(dir)} onChange={(v) => setDir(Number(v) as 1 | -1)}>
                <option value="1">Vzestupně</option>
                <option value="-1">Sestupně</option>
              </Select>
            </Field>
          </div>
        </div>
      </Sheet>

      <Sheet open={!!bulk} onClose={() => setBulk(null)} title={bulk === 'room' ? `Přesunout ${selected.size} položek` : `Změnit kategorii ${selected.size} položek`}
        footer={<><button className="btn-secondary" onClick={() => setBulk(null)}>Zrušit</button><button className="btn-primary" onClick={applyBulk}>Použít</button></>}>
        <Select value={bulkTarget} onChange={setBulkTarget}>
          <option value="">{bulk === 'room' ? 'Bez místnosti' : 'Bez kategorie'}</option>
          {bulk === 'room'
            ? (rooms ?? []).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)
            : (cats ?? []).filter((c) => !c.parentId).flatMap((c) => [
              <option key={c.id} value={c.id}>{c.name}</option>,
              ...(cats ?? []).filter((s) => s.parentId === c.id).map((s) => <option key={s.id} value={s.id}>   › {s.name}</option>),
            ])}
        </Select>
      </Sheet>
    </Page>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button onClick={onClear}><Badge color="#007aff">{label} <X size={12} /></Badge></button>
  );
}
