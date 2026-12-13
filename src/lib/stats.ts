import type { Category, Item, MaintenanceTask, ServiceRecord, TaskLog, Valuation, ValuationType } from '../db/types';
import { toDateStr } from './format';

export interface CostEntry {
  date: string;
  amount: number;
  source: 'maintenance' | ServiceRecord['type'];
  itemId?: string | null;
  categoryId?: string | null;
  label: string;
  refId: string;
}

/** Sjednocený přehled nákladů z údržby (záznamy provedení) a ze servisu. */
export function collectCosts(logs: TaskLog[], tasks: Map<string, MaintenanceTask>, services: ServiceRecord[], items: Map<string, Item>): CostEntry[] {
  const out: CostEntry[] = [];
  for (const l of logs) {
    if (!l.cost) continue;
    const t = tasks.get(l.taskId);
    const it = t?.itemId ? items.get(t.itemId) : undefined;
    out.push({ date: l.date, amount: l.cost, source: 'maintenance', itemId: t?.itemId, categoryId: it?.categoryId ?? t?.categoryId, label: l.activity, refId: l.taskId });
  }
  for (const s of services) {
    if (!s.cost) continue;
    const it = s.itemId ? items.get(s.itemId) : undefined;
    out.push({ date: s.date, amount: s.cost, source: s.type, itemId: s.itemId, categoryId: it?.categoryId, label: s.repair || s.fault || 'Servis', refId: s.id });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function groupSum<T>(arr: T[], key: (x: T) => string | null | undefined, val: (x: T) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of arr) { const k = key(x) ?? '_none'; m.set(k, (m.get(k) ?? 0) + val(x)); }
  return m;
}

export function monthKey(d: string) { return d.slice(0, 7); }

/** Seznam měsíců YYYY-MM od..do včetně. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  let guard = 0;
  while ((y < ty || (y === ty && m <= tm)) && guard++ < 600) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

export interface ValuePoint { month: string; purchase: number; market: number; replacement: number }

/**
 * Vývoj hodnoty inventáře: pro každý měsíc součet posledního známého ocenění
 * každé položky (k poslednímu dni měsíce) zvlášť pro všechny tři typy hodnot.
 */
export function valueTimeline(vals: Valuation[], activeItemIds: Set<string>, toDate: Date = new Date()): ValuePoint[] {
  const relevant = vals.filter((v) => activeItemIds.has(v.itemId)).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  if (!relevant.length) return [];
  const months = monthRange(monthKey(relevant[0].date), monthKey(toDateStr(toDate)));
  const latest: Record<ValuationType, Map<string, number>> = { purchase: new Map(), market: new Map(), replacement: new Map() };
  const out: ValuePoint[] = [];
  let i = 0;
  for (const mo of months) {
    while (i < relevant.length && monthKey(relevant[i].date) <= mo) { const v = relevant[i++]; latest[v.type].set(v.itemId, v.value); }
    const s = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
    out.push({ month: mo, purchase: s(latest.purchase), market: s(latest.market), replacement: s(latest.replacement) });
  }
  return out;
}

export function topCategoryName(id: string | null | undefined, cats: Map<string, Category>): string {
  if (!id || id === '_none') return 'Bez kategorie';
  const c = cats.get(id);
  if (!c) return 'Neznámá';
  return c.parentId ? cats.get(c.parentId)?.name ?? c.name : c.name;
}

// ─── CSV export ─────────────────────────────────────────────

/** CSV se středníkem a BOM – otevře se správně v českém Excelu i Numbers. */
export function toCsv(rows: (string | number | null | undefined)[][]): Blob {
  const esc = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = rows.map((r) => r.map(esc).join(';')).join('\r\n');
  return new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
}
