import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { getStorageInfo, STORAGE_WARN_RATIO } from '../lib/storage';
import { fmtBytes } from '../lib/format';

/** Systémová upozornění: aktualizace aplikace, nedostatek úložiště, offline režim. */
export function SystemBanners() {
  const nav = useNavigate();
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Kontrola aktualizací jednou za hodinu, pokud je aplikace otevřená.
      if (reg) setInterval(() => reg.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });
  const [storageWarn, setStorageWarn] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [dbChanged, setDbChanged] = useState(false);

  useEffect(() => {
    getStorageInfo().then((s) => {
      if (s.supported && s.ratio >= STORAGE_WARN_RATIO) setStorageWarn(`Úložiště je zaplněno na ${Math.round(s.ratio * 100)} % (${fmtBytes(s.usage)} z ${fmtBytes(s.quota)}).`);
    });
    const on = () => setOnline(true), off = () => setOnline(false);
    const vc = () => setDbChanged(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    window.addEventListener('domacnost:versionchange', vc);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('domacnost:versionchange', vc); };
  }, []);

  return (
    <div className="no-print">
      {(needRefresh || dbChanged) && (
        <div className="mx-4 md:mx-8 mt-3 card-pad flex items-center gap-3 border border-ios-blue/30">
          <RefreshCw size={18} className="text-ios-blue shrink-0" />
          <div className="flex-1 text-[14px]">Je k dispozici nová verze aplikace. Vaše data zůstanou zachována.</div>
          <button className="btn-primary h-8 text-[14px]" onClick={() => (needRefresh ? updateServiceWorker(true) : location.reload())}>Aktualizovat</button>
        </div>
      )}
      {storageWarn && (
        <div className="mx-4 md:mx-8 mt-3 card-pad flex items-center gap-3 border border-ios-orange/40">
          <AlertTriangle size={18} className="text-ios-orange shrink-0" />
          <div className="flex-1 text-[14px]">{storageWarn} Vytvořte zálohu a zvažte odstranění velkých příloh.</div>
          <button className="btn-secondary h-8 text-[14px]" onClick={() => nav('/nastaveni')}>Úložiště</button>
        </div>
      )}
      {!online && (
        <div className="mx-4 md:mx-8 mt-3 text-center text-[12px] text-ios-gray">Offline režim – vše funguje, data se ukládají v zařízení.</div>
      )}
    </div>
  );
}
