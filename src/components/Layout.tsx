import { BarChart3, Boxes, ClipboardList, Ellipsis, FileText, House, Search, Settings, Wrench, Archive, Tags, Building2, QrCode, HandCoins } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Loader2 } from 'lucide-react';
import { engine, syncUi } from '../lib/sync';
import { useSyncUi } from '../pages/SyncSettings';
import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { cx, Sheet } from './ui';
import { SystemBanners } from './SystemBanners';

export const NAV = [
  { to: '/', label: 'Přehled', icon: House, end: true },
  { to: '/inventar', label: 'Inventář', icon: Boxes },
  { to: '/udrzba', label: 'Údržba', icon: ClipboardList },
  { to: '/servis', label: 'Servis', icon: Wrench },
  { to: '/dokumenty', label: 'Dokumenty', icon: FileText },
  { to: '/statistiky', label: 'Historie a statistiky', short: 'Statistiky', icon: BarChart3 },
];

const SECONDARY = [
  { to: '/kupci', label: 'Pro kupce', icon: HandCoins },
  { to: '/kategorie', label: 'Kategorie', icon: Tags },
  { to: '/servis/firmy', label: 'Kontakty', icon: Building2 },
  { to: '/qr', label: 'QR štítky', icon: QrCode },
  { to: '/archiv', label: 'Archiv', icon: Archive },
  { to: '/nastaveni', label: 'Nastavení a zálohy', icon: Settings },
];

function SideLink({ to, label, icon: I, end }: { to: string; label: string; icon: typeof House; end?: boolean }) {
  return (
    <NavLink to={to} end={end}
      className={({ isActive }) => cx('flex items-center gap-3 px-3 h-10 rounded-xl text-[15px] transition',
        isActive ? 'bg-ios-blue text-white font-medium' : 'text-ios-label hover:bg-ios-gray5/60')}>
      <I size={19} strokeWidth={1.9} /> {label}
    </NavLink>
  );
}

export function Layout() {
  const nav = useNavigate();
  const loc = useLocation();
  const [more, setMore] = useState(false);
  const mobileTabs = NAV.slice(0, 5);
  const moreActive = !mobileTabs.some((t) => (t.end ? loc.pathname === t.to : loc.pathname.startsWith(t.to)));

  return (
    <div className="min-h-screen md:flex">
      {/* Postranní panel – iPad a počítač */}
      <aside className="hidden md:flex no-print flex-col w-64 lg:w-72 shrink-0 h-screen sticky top-0 border-r border-ios-sep bg-[#f7f7fa]/90 backdrop-blur px-3 pt-6 pb-4">
        <div className="flex items-center gap-2.5 px-3 mb-5">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} className="w-8 h-8" alt="" />
          <div className="font-bold tracking-tight text-[19px]">DOMÁCNOST</div>
        </div>
        <button onClick={() => nav('/hledat')} className="flex items-center gap-2 px-3 h-9 mb-4 rounded-xl bg-ios-gray5/70 text-ios-gray text-[15px] hover:bg-ios-gray5">
          <Search size={16} /> Hledat
        </button>
        <nav className="space-y-0.5">
          {NAV.map((n) => <SideLink key={n.to} {...n} />)}
        </nav>
        <div className="mt-6 mb-1 px-3 text-[12px] uppercase tracking-wide text-ios-gray">Správa</div>
        <nav className="space-y-0.5">
          {SECONDARY.map((n) => <SideLink key={n.to} {...n} />)}
        </nav>
        <SyncFooter />
      </aside>

      <main className="flex-1 min-w-0 pt-safe">
        <SystemBanners />
        <Outlet />
      </main>

      {/* Spodní navigace – iPhone */}
      <nav className="md:hidden no-print fixed bottom-0 inset-x-0 z-40 bg-white/85 backdrop-blur-xl border-t border-ios-sep pb-safe">
        <div className="grid grid-cols-6">
          {mobileTabs.map(({ to, label, icon: I, end, short }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cx('flex flex-col items-center justify-center gap-0.5 h-[52px] text-[10px] font-medium', isActive ? 'text-ios-blue' : 'text-ios-gray')}>
              <I size={23} strokeWidth={1.8} />
              <span className="truncate max-w-full px-0.5">{short ?? label}</span>
            </NavLink>
          ))}
          <button onClick={() => setMore(true)} className={cx('flex flex-col items-center justify-center gap-0.5 h-[52px] text-[10px] font-medium', moreActive ? 'text-ios-blue' : 'text-ios-gray')}>
            <Ellipsis size={23} strokeWidth={1.8} />
            Více
          </button>
        </div>
      </nav>

      <Sheet open={more} onClose={() => setMore(false)} title="Více">
        <MoreList onPick={(to) => { setMore(false); nav(to); }} />
      </Sheet>
    </div>
  );
}

function MoreList({ onPick }: { onPick: (to: string) => void }) {
  const items: { to: string; label: string; icon: typeof House }[] = [
    { to: '/hledat', label: 'Hledat', icon: Search },
    ...NAV.slice(5),
    ...SECONDARY,
  ];
  return (
    <div className="card overflow-hidden divide-ios">
      {items.map(({ to, label, icon: I }) => (
        <button key={to} onClick={() => onPick(to)} className="row-link w-full text-left">
          <I size={20} className="text-ios-blue" /> <span className="text-[16px]">{label}</span>
        </button>
      ))}
    </div>
  );
}

export function Fab({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className="md:hidden no-print fixed right-4 bottom-[calc(68px+env(safe-area-inset-bottom))] z-30 w-14 h-14 rounded-full bg-ios-blue text-white shadow-sheet flex items-center justify-center active:scale-95 transition">
      {children}
    </button>
  );
}

/** Stav synchronizace v patičce postranního panelu. */
function SyncFooter() {
  useSyncUi();
  const meta = useLiveQuery(async () => Object.fromEntries((await engine.sdb.meta.toArray()).map((m) => [m.key, m.value]))) as Record<string, unknown> | undefined;
  const on = !!meta?.token && meta?.mode !== 'new';
  if (!on) return <div className="mt-auto px-3 text-[11px] text-ios-gray2">Data jsou uložena pouze v tomto zařízení.</div>;
  const err = syncUi.error ?? (meta?.lastError as string | null);
  return (
    <NavLink to="/nastaveni" className="mt-auto px-3 text-[11px] text-ios-gray2 flex items-center gap-1.5">
      {syncUi.busy ? <Loader2 size={12} className="animate-spin shrink-0" /> : <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${err ? 'bg-ios-orange' : 'bg-ios-green'}`} />}
      <span className="truncate">{syncUi.busy ? 'Synchronizuji…' : err ? 'Synchronizace čeká' : 'Synchronizováno přes RODINU'}</span>
    </NavLink>
  );
}
