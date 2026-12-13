// PDF ve stejné grafické podobě jako aplikace: prvek se vykreslí do obrázku (html2canvas)
// a rozdělí na stránky A4 (jsPDF). Stránky se lámou mezi prvky označenými data-pdf-break.
// Vše probíhá lokálně v zařízení.
import { createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { downloadBlob } from './files';

const A4 = { w: 210, h: 297, margin: 10 };

export function isAppleTouch(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Vykreslí prvek do PDF A4. */
export async function elementToPdf(el: HTMLElement): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  await document.fonts?.ready;
  const rect = el.getBoundingClientRect();
  const top = rect.top + window.scrollY, left = rect.left + window.scrollX;
  const W = rect.width, H = el.scrollHeight;
  const contentW = A4.w - 2 * A4.margin, contentH = A4.h - 2 * A4.margin - 6; // 6 mm na číslo stránky
  const pxPerMm = W / contentW;
  const pageH = Math.floor(contentH * pxPerMm);

  // místa, kde lze stránku zlomit (začátky řádků / skupin)
  const breaks = [...el.querySelectorAll<HTMLElement>('[data-pdf-break]')]
    .map((b) => Math.round(b.getBoundingClientRect().top - rect.top)).filter((y) => y > 0).sort((a, b) => a - b);
  const cuts: [number, number][] = [];
  for (let start = 0; start < H - 1;) {
    let end = Math.min(start + pageH, H);
    if (end < H) {
      const b = breaks.filter((y) => y > start + pageH * 0.4 && y <= end).pop();
      if (b) end = b;
    }
    cuts.push([start, end]);
    start = end;
  }

  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  for (let i = 0; i < cuts.length; i++) {
    const [s, e] = cuts[i];
    const canvas = await html2canvas(el, {
      scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
      ignoreElements: (n) => n.classList?.contains('no-print') ?? false,
      x: left, y: top + s, width: W, height: e - s, windowWidth: document.documentElement.clientWidth,
    });
    if (i > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', A4.margin, A4.margin, contentW, (e - s) / pxPerMm);
    if (cuts.length > 1) {
      pdf.setFontSize(8); pdf.setTextColor(150);
      pdf.text(`${i + 1} / ${cuts.length}`, A4.w / 2, A4.h - A4.margin + 2, { align: 'center' });
    }
  }
  return pdf.output('blob');
}

/** Vykreslí React obsah mimo obrazovku v dané šířce a převede ho na PDF. */
export async function renderToPdf(node: ReactNode, widthPx = 760): Promise<Blob> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, { position: 'absolute', left: '0', top: '0', width: `${widthPx}px`, zIndex: '-1', background: '#fff', pointerEvents: 'none' });
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    root.render(createElement('div', null, node));
    await new Promise((r) => setTimeout(r, 400)); // obrázky / QR kódy
    await Promise.all([...host.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
    window.scrollTo(0, 0);
    return await elementToPdf(host.firstElementChild as HTMLElement);
  } finally {
    root.unmount();
    host.remove();
  }
}

export type ShareResult = 'shared' | 'cancelled' | 'downloaded' | 'opened';

/** Sdílení PDF – na iPhonu/iPadu systémová nabídka (Mail, Zprávy, Uložit do Souborů, Tisk). */
export async function sharePdf(blob: Blob, filename: string, title: string): Promise<ShareResult> {
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

/** Tisk PDF: na iPhonu/iPadu přes systémovou nabídku (volba Tisk), jinde se PDF otevře v prohlížeči. */
export async function printPdf(blob: Blob, filename: string, title: string): Promise<ShareResult> {
  if (isAppleTouch()) return sharePdf(blob, filename, title);
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (w) return 'opened';
  downloadBlob(blob, filename);
  return 'downloaded';
}

export const safeFilename = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'soupis';
