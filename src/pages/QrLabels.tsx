import { Loader2, Printer } from 'lucide-react';
import { isAppleTouch, printPdf, renderToPdf } from '../lib/pdf';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QrImage, itemUrl } from '../components/QR';
import { Field, Page, PageHeader, SearchInput, Section, Segmented, Select, cx } from '../components/ui';
import { roomPath, useCategories, useItems, useMap, useRooms } from '../lib/hooks';
import { itemMatchesQuery } from '../lib/inventory';

type Size = 'S' | 'M' | 'L';
const SIZES: Record<Size, { cols: string; qr: number; label: string }> = {
  S: { cols: 'grid-cols-4', qr: 96, label: 'Malé (4 v řadě)' },
  M: { cols: 'grid-cols-3', qr: 128, label: 'Střední (3 v řadě)' },
  L: { cols: 'grid-cols-2', qr: 180, label: 'Velké (2 v řadě)' },
};

/** Tisk QR štítků – generuje se lokálně (knihovna qrcode), bez externího API. */
export default function QrLabels() {
  const [params] = useSearchParams();
  const items = useItems() ?? [];
  const rooms = useRooms() ?? []; const roomMap = useMap(rooms);
  const cats = useCategories() ?? []; const catMap = useMap(cats);
  const [selected, setSelected] = useState<Set<string>>(() => new Set((params.get('ids') ?? '').split(',').filter(Boolean)));
  const [q, setQ] = useState('');
  const [room, setRoom] = useState('');
  const [size, setSize] = useState<Size>('M');
  const [showRoom, setShowRoom] = useState(true);
  const [copies, setCopies] = useState(1);
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => items.filter((i) => (!room || i.roomId === room) && itemMatchesQuery(i, q, roomMap, catMap)).sort((a, b) => a.name.localeCompare(b.name, 'cs')), [items, room, q, roomMap, catMap]);
  const chosen = items.filter((i) => selected.has(i.id)).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  const labels = chosen.flatMap((i) => Array.from({ length: copies }, (_, k) => ({ i, k })));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const S = SIZES[size];
  // Na iPhonu/iPadu (zejména v aplikaci z plochy) window.print() nefunguje – vytvoří se PDF a otevře nabídka s volbou Tisk.
  const doPrint = async () => {
    if (!isAppleTouch()) { window.print(); return; }
    setBusy(true);
    try {
      const blob = await renderToPdf(<Sheet labels={labels} S={S} showRoom={showRoom} roomOf={(id) => roomPath(id, roomMap)} />, 718);
      await printPdf(blob, 'qr-stitky.pdf', 'QR štítky');
    } finally { setBusy(false); }
  };

  return (
    <Page>
      <div className="no-print">
        <PageHeader back title="QR štítky" subtitle="Po načtení kódu se otevře karta zařízení v aplikaci"
          actions={<button className="btn-primary" disabled={!chosen.length} onClick={doPrint}>{busy ? <Loader2 size={17} className="animate-spin" /> : <Printer size={17} />} Tisknout ({labels.length})</button>} />
        <div className="grid grid-cols-1 md:grid-cols-[1fr_1.2fr] gap-4 mt-3">
          <div className="min-w-0">
            <Section title="Výběr položek" action={<div className="flex gap-1">
              <button className="btn-plain h-7 text-[13px]" onClick={() => setSelected(new Set([...selected, ...list.map((i) => i.id)]))}>Vše</button>
              <button className="btn-plain h-7 text-[13px]" onClick={() => setSelected(new Set())}>Nic</button>
            </div>}>
              <div className="space-y-2 mb-2">
                <SearchInput value={q} onChange={setQ} />
                <Select value={room} onChange={setRoom}><option value="">Všechny místnosti</option>{rooms.map((r) => <option key={r.id} value={r.id}>{roomPath(r.id, roomMap)}</option>)}</Select>
              </div>
              <div className="card divide-ios max-h-[50vh] overflow-y-auto">
                {list.map((i) => (
                  <label key={i.id} className="row-link">
                    <input type="checkbox" className="w-5 h-5 accent-ios-blue" checked={selected.has(i.id)} onChange={() => toggle(i.id)} />
                    <div className="flex-1 min-w-0"><div className="text-[15px] truncate">{i.name}</div><div className="text-[12px] text-ios-gray truncate">{roomPath(i.roomId, roomMap)}</div></div>
                  </label>
                ))}
              </div>
            </Section>
            <Section title="Nastavení tisku">
              <div className="card-pad space-y-3">
                <Segmented value={size} onChange={setSize} options={(Object.keys(SIZES) as Size[]).map((k) => ({ value: k, label: SIZES[k].label }))} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Kopií od každého"><Select value={String(copies)} onChange={(v) => setCopies(Number(v))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
                  <label className="flex items-center gap-2 mt-6 text-[15px]"><input type="checkbox" className="w-5 h-5 accent-ios-blue" checked={showRoom} onChange={(e) => setShowRoom(e.target.checked)} /> Zobrazit místnost</label>
                </div>
                <p className="text-[12px] text-ios-gray">Kód obsahuje pouze odkaz na kartu položky v této aplikaci (adresa + identifikátor). Funguje v zařízení, kde jsou data uložena.</p>
              </div>
            </Section>
          </div>
          <Section title="Náhled" className="min-w-0">
            <div className="card-pad">{chosen.length === 0 ? <div className="text-ios-gray text-[14px] text-center py-10">Vyberte položky vlevo.</div> : <Sheet labels={labels} S={S} showRoom={showRoom} roomOf={(id) => roomPath(id, roomMap)} />}</div>
          </Section>
        </div>
      </div>
      <div className="print-only"><Sheet labels={labels} S={S} showRoom={showRoom} roomOf={(id) => roomPath(id, roomMap)} /></div>
    </Page>
  );
}

function Sheet({ labels, S, showRoom, roomOf }: { labels: { i: { id: string; name: string; roomId?: string | null }; k: number }[]; S: { cols: string; qr: number }; showRoom: boolean; roomOf: (id?: string | null) => string }) {
  return (
    <div className={cx('grid gap-2', S.cols)}>
      {labels.map(({ i, k }) => (
        <div key={`${i.id}-${k}`} className="border border-dashed border-ios-gray3 rounded-lg p-2 flex flex-col items-center text-center break-inside-avoid" style={{ pageBreakInside: 'avoid' }}>
          <QrImage text={itemUrl(i.id)} size={S.qr} />
          <div className="text-[11px] font-semibold leading-tight mt-1 line-clamp-2">{i.name}</div>
          {showRoom && i.roomId && <div className="text-[9px] text-ios-gray leading-tight">{roomOf(i.roomId)}</div>}
          <div className="text-[8px] text-ios-gray2 mt-0.5">DOMÁCNOST</div>
        </div>
      ))}
    </div>
  );
}
