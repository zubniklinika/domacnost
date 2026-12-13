import { useLiveQuery } from 'dexie-react-hooks';
import { ContactCard } from '../../components/ContactCard';
import { Archive, ArchiveRestore, ClipboardList, Copy, MoveRight, Pencil, Plus, Printer, QrCode, Trash2, Wrench } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Attachments, Thumb } from '../../components/Attachments';
import { QrImage, itemUrl } from '../../components/QR';
import { Badge, Empty, IconBadge, KeyVal, List, Page, PageHeader, Row, Section, Select, Sheet, useUI } from '../../components/ui';
import { db } from '../../db/db';
import { fmtDate, fmtMoney, fmtRelative, today, diffDays } from '../../lib/format';
import { roomPath, useCategories, useMap, useRooms } from '../../lib/hooks';
import { CONDITION_LABELS, FREQUENCY_LABELS, SERVICE_TYPE_COLORS, SERVICE_TYPE_LABELS } from '../../lib/labels';
import { duplicateItem, hardDeleteItem, moveItems, saveItem, setArchived } from '../../lib/repo';
import { dueBucket } from '../../lib/schedule';
import { ValuationSection } from './ValuationSection';

export default function ItemDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const item = useLiveQuery(async () => (await db.items.get(id)) ?? null, [id]);
  const rooms = useRooms();
  const cats = useCategories(true);
  const roomMap = useMap(rooms);
  const catMap = useMap(cats);
  const tasks = useLiveQuery(() => db.tasks.where('itemId').equals(id).filter((t) => !t.archived).toArray(), [id]) ?? [];
  const services = useLiveQuery(() => db.services.where('itemId').equals(id).filter((s) => !s.archived).reverse().sortBy('date'), [id]) ?? [];
  const contacts = useMap(useLiveQuery(() => db.contacts.toArray()));
  const cover = useLiveQuery(async () => {
    if (item?.coverPhotoId) { const d = await db.documents.get(item.coverPhotoId); if (d && !d.archived) return d.fileId; }
    return (await db.documents.where('itemId').equals(id).filter((d) => d.category === 'photo' && !d.archived).first())?.fileId ?? null;
  }, [id, item?.coverPhotoId]);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTo, setMoveTo] = useState('');
  const [qrOpen, setQrOpen] = useState(false);

  if (item === undefined) return <Page><PageHeader title="" back="/inventar" /></Page>;
  if (!item) return <Page><PageHeader title="Položka nenalezena" back="/inventar" /><Empty title="Položka neexistuje" text="Mohla být trvale smazána nebo pochází z jiného zařízení." /></Page>;

  const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
  const sub = item.subcategoryId ? catMap.get(item.subcategoryId) : undefined;
  const warrantyLeft = item.warrantyTo ? diffDays(item.warrantyTo, today()) : null;
  const serviceCost = services.reduce((a, s) => a + (s.cost ?? 0), 0);

  const doArchive = async () => {
    if (await confirm({ title: 'Archivovat položku?', message: 'Položka se skryje z inventáře, ale zůstane zachována včetně historie, ocenění a příloh. Z archivu ji můžete kdykoli obnovit.', confirmLabel: 'Archivovat' })) {
      await setArchived('items', item.id, true);
      toast('Položka archivována');
    }
  };
  const doDelete = async () => {
    if (await confirm({ title: 'Trvale smazat položku?', message: <>Smaže se položka „{item.name}“, její historie ocenění a všechny přílohy. Úkoly údržby a servisní záznamy zůstanou zachovány bez vazby. <b>Tuto akci nelze vrátit.</b></>, confirmLabel: 'Trvale smazat', danger: true, requireText: 'SMAZAT' })) {
      await hardDeleteItem(item.id);
      toast('Položka smazána');
      nav('/inventar', { replace: true });
    }
  };

  return (
    <Page>
      <PageHeader back title={item.name}
        subtitle={<span className="flex flex-wrap items-center gap-1.5">
          {[item.brand, item.model].filter(Boolean).join(' ') || null}
          {item.archived ? <Badge color="#ff9500">Archivováno</Badge> : null}
        </span>}
        actions={<button className="btn-primary" onClick={() => nav(`/inventar/${item.id}/upravit`)}><Pencil size={16} /> <span className="hidden sm:inline">Upravit</span></button>} />

      <div className="grid md:grid-cols-[1fr_1.4fr] gap-4 mt-3">
        <div className="card overflow-hidden aspect-[4/3] md:aspect-auto md:min-h-[240px]">
          {cover ? <Thumb fileId={cover} className="w-full h-full" /> : (
            <div className="w-full h-full flex items-center justify-center" style={{ background: (cat?.color ?? '#8e8e93') + '15' }}><IconBadge icon={cat?.icon} color={cat?.color} size={64} /></div>
          )}
        </div>
        <List className="self-start">
          <KeyVal label="Kategorie" value={cat ? <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: cat.color }} />{cat.name}{sub ? ` › ${sub.name}` : ''}</span> : null} />
          <KeyVal label="Místnost" value={item.roomId ? <button className="text-ios-blue" onClick={() => nav(`/mistnosti/${item.roomId}`)}>{roomPath(item.roomId, roomMap)}</button> : null} />
          <KeyVal label="Přesné umístění" value={item.location} />
          <KeyVal label="Stav" value={item.condition ? CONDITION_LABELS[item.condition] : null} />
          <KeyVal label="Záruka" value={item.warrantyTo ? (
            <span className="inline-flex items-center gap-2">{fmtDate(item.warrantyFrom)} – {fmtDate(item.warrantyTo)}
              <Badge color={warrantyLeft! < 0 ? '#8e8e93' : warrantyLeft! < 60 ? '#ff9500' : '#34c759'}>{warrantyLeft! < 0 ? 'skončila' : `${warrantyLeft} dní`}</Badge>
            </span>) : null} />
        </List>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar mt-4 -mx-1 px-1">
        <button className="btn-secondary h-9 text-[14px]" onClick={() => { setMoveTo(item.roomId ?? ''); setMoveOpen(true); }}><MoveRight size={16} /> Přesunout</button>
        <button className="btn-secondary h-9 text-[14px]" onClick={async () => { const nid = await duplicateItem(item.id); toast('Vytvořena kopie'); nav(`/inventar/${nid}`); }}><Copy size={16} /> Duplikovat</button>
        <button className="btn-secondary h-9 text-[14px]" onClick={() => setQrOpen(true)}><QrCode size={16} /> QR kód</button>
        <button className="btn-secondary h-9 text-[14px]" onClick={() => nav(`/udrzba/novy?polozka=${item.id}`)}><ClipboardList size={16} /> Plán údržby</button>
        <button className="btn-secondary h-9 text-[14px]" onClick={() => nav(`/servis/novy?polozka=${item.id}`)}><Wrench size={16} /> Servisní zásah</button>
      </div>

      <Section title="Identifikace a pořízení">
        <List>
          <KeyVal label="Značka" value={item.brand} />
          <KeyVal label="Model" value={item.model} />
          <KeyVal label="Výrobní číslo" value={item.manufacturerNumber && <span className="font-mono text-[14px] select-all">{item.manufacturerNumber}</span>} />
          <KeyVal label="Sériové číslo" value={item.serialNumber && <span className="font-mono text-[14px] select-all">{item.serialNumber}</span>} />
          <KeyVal label="Datum pořízení" value={item.purchaseDate && fmtDate(item.purchaseDate)} />
          <KeyVal label="Dodavatel" value={item.supplier} />
          {(item.customFields ?? []).map((f, i) => <KeyVal key={i} label={f.key || '—'} value={f.value} />)}
        </List>
        {item.note && <div className="card-pad mt-3 text-[15px] whitespace-pre-wrap">{item.note}</div>}
      </Section>

      <ValuationSection item={item} />

      <Attachments links={{ itemId: item.id }} title="Fotografie a dokumenty"
        categories={['photo', 'invoice', 'receipt', 'manual', 'datasheet', 'warranty', 'service', 'other']}
        defaultCategory="invoice" coverId={item.coverPhotoId}
        onSetCover={async (docId) => { await saveItem({ ...item, coverPhotoId: docId }); toast('Titulní fotografie nastavena'); }} />

      {item.contactId && contacts.get(item.contactId) && !contacts.get(item.contactId)!.archived && (
        <Section title="Servisní firma"><ContactCard contact={contacts.get(item.contactId)!} subject={item.name} /></Section>
      )}

      <Section title="Plán údržby" action={<button className="btn-plain h-8 text-[14px]" onClick={() => nav(`/udrzba/novy?polozka=${item.id}`)}><Plus size={16} /> Úkol</button>}>
        {tasks.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Zařízení nemá nastavenou pravidelnou údržbu.</div> : (
          <List>
            {tasks.map((t) => {
              const b = dueBucket(t);
              return <Row key={t.id} title={t.title} onClick={() => nav(`/udrzba/${t.id}`)}
                subtitle={`${FREQUENCY_LABELS[t.frequency]}${t.lastDone ? ` · naposledy ${fmtDate(t.lastDone)}` : ''}`}
                right={<span className={b === 'overdue' ? 'text-ios-red' : b === 'today' ? 'text-ios-orange' : ''}>{t.status === 'done' ? 'Hotovo' : fmtRelative(t.nextDue)}</span>} />;
            })}
          </List>
        )}
      </Section>

      <Section title={`Servisní historie${services.length ? ` · ${fmtMoney(serviceCost)}` : ''}`} action={<button className="btn-plain h-8 text-[14px]" onClick={() => nav(`/servis/novy?polozka=${item.id}`)}><Plus size={16} /> Zásah</button>}>
        {services.length === 0 ? <div className="card-pad text-[14px] text-ios-gray">Zatím žádné servisní zásahy.</div> : (
          <List>
            {services.map((s) => (
              <Row key={s.id} onClick={() => nav(`/servis/${s.id}`)}
                icon={<Wrench size={16} />} iconColor={SERVICE_TYPE_COLORS[s.type]}
                title={`${SERVICE_TYPE_LABELS[s.type]} · ${fmtDate(s.date)}`}
                subtitle={[s.contactId && contacts.get(s.contactId)?.name, s.repair || s.fault].filter(Boolean).join(' · ')}
                right={fmtMoney(s.cost)} />
            ))}
          </List>
        )}
      </Section>

      <Section title="Správa záznamu">
        <div className="card-pad flex flex-wrap gap-2">
          {item.archived ? (
            <>
              <button className="btn-secondary" onClick={async () => { await setArchived('items', item.id, false); toast('Obnoveno'); }}><ArchiveRestore size={16} /> Obnovit z archivu</button>
              <button className="btn-danger" onClick={doDelete}><Trash2 size={16} /> Trvale smazat</button>
            </>
          ) : (
            <button className="btn-danger" onClick={doArchive}><Archive size={16} /> Archivovat</button>
          )}
          <div className="text-[12px] text-ios-gray w-full mt-1">Vytvořeno {fmtDate(item.createdAt)} · upraveno {fmtDate(item.updatedAt)}</div>
        </div>
      </Section>

      <Sheet open={moveOpen} onClose={() => setMoveOpen(false)} title="Přesunout do místnosti"
        footer={<><button className="btn-secondary" onClick={() => setMoveOpen(false)}>Zrušit</button>
          <button className="btn-primary" onClick={async () => { await moveItems([item.id], moveTo || null); setMoveOpen(false); toast('Přesunuto'); }}>Přesunout</button></>}>
        <Select value={moveTo} onChange={setMoveTo}>
          <option value="">— Bez místnosti —</option>
          {(rooms ?? []).map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}
        </Select>
      </Sheet>

      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title="QR kód zařízení"
        footer={<><button className="btn-secondary" onClick={() => setQrOpen(false)}>Zavřít</button><button className="btn-primary" onClick={() => nav(`/qr?ids=${item.id}`)}><Printer size={16} /> Tisk štítku</button></>}>
        <div className="flex flex-col items-center text-center">
          <QrImage text={itemUrl(item.id)} size={220} />
          <div className="font-semibold mt-3">{item.name}</div>
          <div className="text-[12px] text-ios-gray break-all mt-1">{itemUrl(item.id)}</div>
          <p className="text-[13px] text-ios-gray mt-3">Po načtení fotoaparátem se otevře karta položky v této aplikaci. Data se nikam neodesílají – kód obsahuje pouze odkaz s identifikátorem.</p>
        </div>
      </Sheet>
    </Page>
  );
}
