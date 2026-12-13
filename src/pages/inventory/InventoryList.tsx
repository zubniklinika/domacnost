import { Boxes, CheckSquare, ChevronsDownUp, ChevronsUpDown, DoorOpen, Filter, HandCoins, LayoutGrid, List as ListIcon, MoveRight, Plus, Tags, X } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Fab } from '../../components/Layout';
import { Badge, Empty, Field, List, MoneyInput, Page, PageHeader, SearchInput, Segmented, Select, Sheet, TextArea, TextInput, useUI } from '../../components/ui';
import { db } from '../../db/db';
import type { Item } from '../../db/types';
import { fmtMoney, nowIso, today } from '../../lib/format';
import { roomDescendants, roomPath, useCategories, useItems, useMap, useRooms } from '../../lib/hooks';
import { filterItems, sortItems, totals, type SortKey } from '../../lib/inventory';
import { CONDITION_LABELS } from '../../lib/labels';
import { logActivity, moveItems } from '../../lib/repo';
import { addToBuyerList, createBuyerList, resolveScope } from '../../lib/buyer';
import { ItemCardTile, ItemRow } from './ItemCard';
import { GroupCard } from '../../components/GroupCard';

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
  const [selRooms, setSelRooms] = useState<Set<string>>(new Set());
  const [selCats, setSelCats] = useState<Set<string>>(new Set());
  const [buyerOpen, setBuyerOpen] = useState(false);
  const [buyerTarget, setBuyerTarget] = useState('');
  const [buyerForm, setBuyerForm] = useState<{ name: string; buyer: string; askingPrice: number | null; note: string }>({ name: 'Vybavení pro kupce', buyer: '', askingPrice: null, note: '' });
  const buyerLists = useLiveQuery(() => db.buyerLists.filter((l) => !l.archived).toArray(), []);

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

  const scope = useMemo(() => ({ itemIds: [...selected], roomIds: [...selRooms], categoryIds: [...selCats] }), [selected, selRooms, selCats]);
  const effective = useMemo(() => (items && rooms ? resolveScope(scope, items, rooms) : []), [scope, items, rooms]);
  const effectiveIds = useMemo(() => new Set(effective.map((i) => i.id)), [effective]);
  const selTotals = totals(effective);
  const clearSelection = () => { setSelected(new Set()); setSelRooms(new Set()); setSelCats(new Set()); };

  const t = totals(filtered);
  const activeFilters = [roomFilter, catFilter, condFilter, warrantyFilter].filter(Boolean).length;

  // rozbalené skupiny (pamatuje si zvlášť místnosti a kategorie); při hledání/filtru je vše rozbalené
  const [openMap, setOpenMap] = useState<Record<string, string[]>>(() => {
    try { return JSON.parse(localStorage.getItem('inv.open') ?? '{}'); } catch { return {}; }
  });
  const searching = !!q.trim() || activeFilters > 0;
  const isOpen = (k: string) => searching || (openMap[mode] ?? []).includes(k);
  const setOpenList = (list: string[]) => {
    const next = { ...openMap, [mode]: list };
    setOpenMap(next); localStorage.setItem('inv.open', JSON.stringify(next));
  };
  const toggleOpen = (k: string) => { const cur = openMap[mode] ?? []; setOpenList(cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]); };
  const allOpen = groups.every((g) => isOpen(g.key));

  const toggle = (id: string) => {
    if (effectiveIds.has(id) && !selected.has(id)) {
      // položka je vybraná přes celou místnost/kategorii → celek se rozloží na jednotlivé položky bez této
      setSelRooms(new Set()); setSelCats(new Set());
      setSelected(new Set([...effectiveIds].filter((x) => x !== id)));
      return;
    }
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const toggleGroup = (key: string) => {
    const set = mode === 'rooms' ? selRooms : selCats;
    const n = new Set(set);
    if (n.has(key)) n.delete(key); else n.add(key);
    (mode === 'rooms' ? setSelRooms : setSelCats)(n);
  };

  const saveBuyer = async () => {
    if (!effective.length) return;
    if (buyerTarget) {
      const added = await addToBuyerList(buyerTarget, scope);
      toast(`Přidáno ${added} položek do soupisu`);
      nav(`/kupci/${buyerTarget}`);
    } else {
      const id = await createBuyerList({ ...buyerForm, scope });
      toast('Soupis pro kupce uložen');
      nav(`/kupci/${id}`);
    }
    setBuyerOpen(false); setSelecting(false); clearSelection();
  };

  const applyBulk = async () => {
    const ids = [...effectiveIds];
    if (bulk === 'room') await moveItems(ids, bulkTarget || null);
    if (bulk === 'category') {
      const c = catMap.get(bulkTarget);
      const parent = c?.parentId ?? (bulkTarget || null);
      const sub = c?.parentId ? c.id : null;
      await db.items.where('id').anyOf(ids).modify({ categoryId: parent, subcategoryId: sub, updatedAt: nowIso() });
      await logActivity('item', `Změněna kategorie u ${ids.length} položek na „${c?.name ?? 'bez kategorie'}“`);
    }
    toast(`Upraveno ${ids.length} položek`);
    setBulk(null); setSelecting(false); clearSelection();
  };

  return (
    <Page>
      <PageHeader title="Inventář" subtitle={items ? `${t.count} položek · ${fmtMoney(t.market)} aktuální hodnota` : undefined}
        actions={<>
          <button className={selecting ? 'btn-icon text-white bg-ios-blue' : 'btn-icon'} title="Vybrat položky, místnosti nebo kategorie" aria-label="Vybrat" onClick={() => { setSelecting(!selecting); clearSelection(); }}><CheckSquare size={20} /></button>
          <button className="btn-icon" title="Soupisy pro kupce" aria-label="Soupisy pro kupce" onClick={() => nav('/kupci')}><HandCoins size={20} /></button>
          <button className="btn-icon" title="Upravit místnosti" aria-label="Upravit místnosti" onClick={() => nav('/mistnosti')}><DoorOpen size={20} /></button>
          <button className="btn-icon" title="Upravit kategorie" aria-label="Upravit kategorie" onClick={() => nav('/kategorie')}><Tags size={20} /></button>
          <button className="btn-primary hidden md:inline-flex" onClick={() => nav('/inventar/nova')}><Plus size={18} /> Nová položka</button>
        </>} />

      <div className="space-y-2.5 mt-2">
        <SearchInput value={q} onChange={setQ} placeholder="Název, značka, model, výrobní číslo, místnost…" />
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={mode} onChange={(v) => setParam('podle', v === 'all' ? null : v)}
            options={[{ value: 'all', label: 'Vše' }, { value: 'rooms', label: 'Podle místností' }, { value: 'categories', label: 'Podle kategorií' }]} />
          {mode !== 'all' && !searching && (
            <button className="btn-plain h-8 px-2 text-[13px]" onClick={() => setOpenList(allOpen ? [] : groups.map((g) => g.key))}>
              {allOpen ? <><ChevronsDownUp size={15} /> Sbalit vše</> : <><ChevronsUpDown size={15} /> Rozbalit vše</>}
            </button>
          )}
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
        <div className="sticky top-2 z-20 mt-3 card-pad space-y-2 border border-ios-blue/30">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium truncate">
                Vybráno: {effective.length} {effective.length === 1 ? 'položka' : effective.length >= 2 && effective.length <= 4 ? 'položky' : 'položek'}
                {selRooms.size > 0 && ` · ${selRooms.size} ${selRooms.size === 1 ? 'celá místnost' : 'celé místnosti'}`}
                {selCats.size > 0 && ` · ${selCats.size} ${selCats.size === 1 ? 'celá kategorie' : 'celé kategorie'}`}
              </div>
              <div className="text-[12px] text-ios-gray truncate">
                {effective.length ? `Aktuální hodnota ${fmtMoney(selTotals.market)} · pořizovací ${fmtMoney(selTotals.purchase)}`
                  : mode === 'all' ? 'Klepněte na položky, nebo přepněte na „Podle místností / kategorií“ a vyberte celé skupiny.' : 'Vyberte celé skupiny zaškrtnutím u nadpisu, nebo jednotlivé položky.'}
              </div>
            </div>
            <button className="btn-icon shrink-0" aria-label="Zrušit výběr" onClick={() => { setSelecting(false); clearSelection(); }}><X size={18} /></button>
          </div>
          <div className="flex items-center gap-1">
            <button className="btn-plain h-8 text-[14px] px-2 whitespace-nowrap" onClick={() => setSelected(new Set([...selected, ...filtered.map((i) => i.id)]))}>Vše</button>
            {(selected.size + selRooms.size + selCats.size) > 0 && <button className="btn-plain h-8 text-[14px] px-2 whitespace-nowrap" onClick={clearSelection}>Nic</button>}
            <div className="ml-auto flex justify-end gap-1.5 shrink-0">
              <button className="btn-secondary h-8 text-[14px]" disabled={!effective.length} aria-label="Přesunout do místnosti" onClick={() => { setBulkTarget(''); setBulk('room'); }}><MoveRight size={15} /><span className="hidden sm:inline">Přesunout</span></button>
              <button className="btn-secondary h-8 text-[14px]" disabled={!effective.length} aria-label="Změnit kategorii" onClick={() => { setBulkTarget(''); setBulk('category'); }}><Tags size={15} /><span className="hidden sm:inline">Kategorie</span></button>
              <button className="btn-primary h-8 text-[14px] whitespace-nowrap" disabled={!effective.length} onClick={() => { setBuyerTarget(''); setBuyerOpen(true); }}><HandCoins size={15} /> Pro kupce</button>
            </div>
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
        groups.map((g) => {
          const body = viewState === 'cards' && !selecting ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {g.items.map((i) => <ItemCardTile key={i.id} item={i} rooms={roomMap} cats={catMap} />)}
            </div>
          ) : (
            g.items.map((i) => <ItemRow key={i.id} item={i} rooms={roomMap} cats={catMap} selectable={selecting} selected={effectiveIds.has(i.id)} onToggle={() => toggle(i.id)} />)
          );
          if (!g.title) return viewState === 'cards' && !selecting ? <div key={g.key} className="mt-3">{body}</div> : <List key={g.key} className="mt-3">{body}</List>;
          const gt = totals(g.items);
          const whole = (mode === 'rooms' ? selRooms : selCats).has(g.key);
          const picked = g.items.filter((i) => effectiveIds.has(i.id)).length;
          return (
            <GroupCard key={g.key} title={g.title} icon={g.icon} color={g.color} count={g.items.length} value={fmtMoney(gt.market)}
              sub={selecting && picked > 0 ? <span className="text-ios-blue">{whole ? 'vybráno celé' : `vybráno ${picked}`}</span> : gt.purchase ? `pořízeno ${fmtMoney(gt.purchase)}` : undefined}
              open={isOpen(g.key)} onToggle={() => toggleOpen(g.key)}
              check={selecting && g.key !== '_none' ? { checked: whole, onChange: () => toggleGroup(g.key), label: `Vybrat celou ${mode === 'rooms' ? 'místnost' : 'kategorii'} ${g.title}` } : undefined}>
              {viewState === 'cards' && !selecting ? <div className="p-3 bg-ios-bg">{body}</div> : body}
            </GroupCard>
          );
        })
      )}

      {filtered.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-2 text-center">
          <div className="card-pad py-3 min-w-0"><div className="text-[11px] text-ios-gray">Pořizovací cena</div><div className="font-semibold text-[15px] truncate">{fmtMoney(t.purchase)}</div></div>
          <div className="card-pad py-3 min-w-0"><div className="text-[11px] text-ios-gray">Aktuální hodnota</div><div className="font-semibold text-[15px] truncate">{fmtMoney(t.market)}</div></div>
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
      <Sheet open={buyerOpen} onClose={() => setBuyerOpen(false)} title="Záznam pro budoucího kupce"
        footer={<><button className="btn-secondary" onClick={() => setBuyerOpen(false)}>Zrušit</button><button className="btn-primary" onClick={saveBuyer}>{buyerTarget ? 'Přidat do soupisu' : 'Uložit soupis'}</button></>}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="card-pad py-2.5 min-w-0"><div className="text-[11px] text-ios-gray">Aktuální hodnota · {effective.length} pol.</div><div className="font-semibold text-[15px] truncate">{fmtMoney(selTotals.market)}</div></div>
            <div className="card-pad py-2.5 min-w-0"><div className="text-[11px] text-ios-gray">Pořizovací cena</div><div className="font-semibold text-[15px] truncate">{fmtMoney(selTotals.purchase)}</div></div>
          </div>
          {(buyerLists?.length ?? 0) > 0 && (
            <Field label="Uložit do">
              <Select value={buyerTarget} onChange={setBuyerTarget}>
                <option value="">Nový soupis</option>
                {buyerLists!.map((l) => <option key={l.id} value={l.id}>Přidat do: {l.name}</option>)}
              </Select>
            </Field>
          )}
          {!buyerTarget && <>
            <Field label="Název soupisu"><TextInput value={buyerForm.name} onChange={(e) => setBuyerForm({ ...buyerForm, name: e.target.value })} /></Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Kupující (nepovinné)" className="min-w-0"><TextInput value={buyerForm.buyer} onChange={(e) => setBuyerForm({ ...buyerForm, buyer: e.target.value })} /></Field>
              <Field label="Cena pro kupce (nepovinné)" className="min-w-0" hint={`Aktuální hodnota je ${fmtMoney(selTotals.market)}`}><MoneyInput value={buyerForm.askingPrice} onChange={(v) => setBuyerForm({ ...buyerForm, askingPrice: v })} /></Field>
            </div>
            <Field label="Poznámka"><TextArea rows={2} value={buyerForm.note} onChange={(e) => setBuyerForm({ ...buyerForm, note: e.target.value })} placeholder="Např. vybavení zůstává v domě, předání při podpisu smlouvy" /></Field>
          </>}
          <p className="text-[12px] text-ios-gray">Soupis zachytí položky a jejich ceny k dnešnímu dni. Inventář se tím nijak nemění.{selRooms.size + selCats.size > 0 ? ' Celé místnosti a kategorie lze později aktualizovat – zahrnou i nově přidané věci.' : ''}</p>
        </div>
      </Sheet>
    </Page>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button onClick={onClear}><Badge color="#007aff">{label} <X size={12} /></Badge></button>
  );
}
