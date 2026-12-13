import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** Adresa karty položky, kterou kóduje QR štítek (funguje offline v nainstalované PWA). */
export function itemUrl(id: string): string {
  const base = `${location.origin}${location.pathname}`.replace(/index\.html$/, '');
  return `${base}#/i/${id}`;
}

export function useQrDataUrl(text: string, size = 256): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { width: size, margin: 1, errorCorrectionLevel: 'M' }).then((u) => alive && setUrl(u));
    return () => { alive = false; };
  }, [text, size]);
  return url;
}

export function QrImage({ text, size = 160, className }: { text: string; size?: number; className?: string }) {
  const url = useQrDataUrl(text, size * 2);
  return url ? <img src={url} width={size} height={size} alt="QR kód" className={className} style={{ imageRendering: 'pixelated' }} /> : <div style={{ width: size, height: size }} className="bg-ios-gray6 rounded" />;
}
