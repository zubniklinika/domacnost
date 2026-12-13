export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export const nowIso = () => new Date().toISOString();

/** Dnešní datum v lokálním čase jako YYYY-MM-DD. */
export const today = (): string => toDateStr(new Date());

export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parsuje YYYY-MM-DD jako lokální datum (bez posunu časové zóny). */
export function parseDate(s?: string | null): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function addDays(s: string, days: number): string {
  const d = parseDate(s) ?? new Date();
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function addMonths(s: string, months: number): string {
  const d = parseDate(s) ?? new Date();
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toDateStr(d);
}

export function diffDays(a: string, b: string): number {
  const da = parseDate(a), dbb = parseDate(b);
  if (!da || !dbb) return 0;
  return Math.round((da.getTime() - dbb.getTime()) / 86400000);
}

const dateFmt = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function fmtDate(s?: string | null): string {
  if (!s) return '—';
  if (s.length > 10) return dateTimeFmt.format(new Date(s));
  const d = parseDate(s);
  return d ? dateFmt.format(d) : '—';
}

export function fmtRelative(s?: string | null): string {
  if (!s) return 'Bez termínu';
  const d = diffDays(s, today());
  if (d === 0) return 'Dnes';
  if (d === 1) return 'Zítra';
  if (d === -1) return 'Včera';
  if (d < 0) return `Před ${-d} ${plural(-d, 'dnem', 'dny', 'dny')}`;
  if (d < 7) return `Za ${d} ${plural(d, 'den', 'dny', 'dní')}`;
  return fmtDate(s);
}

const czk = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 });
const czkCompact = new Intl.NumberFormat('cs-CZ', { notation: 'compact', maximumFractionDigits: 1 });

export function fmtMoney(v?: number | null): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return czk.format(v);
}

/** Krátký formát pro osy grafů: 3,6 tis. / 1,2 mil. */
export function fmtMoneyCompact(v: number): string {
  return czkCompact.format(v);
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} kB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

/** Normalizace pro vyhledávání bez diakritiky a velikosti písmen. */
export function norm(s?: string | null): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function parseMoney(s: string): number | null {
  const t = s.replace(/\s/g, '').replace(',', '.').replace(/Kč/i, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const sum = (arr: (number | null | undefined)[]) =>
  arr.reduce<number>((a, b) => a + (typeof b === 'number' && Number.isFinite(b) ? b : 0), 0);
