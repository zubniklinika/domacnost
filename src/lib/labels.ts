import type { DocCategory, Frequency, IntervalUnit, ItemCondition, ServiceType, TaskStatus, ValuationType } from '../db/types';

export const CONDITION_LABELS: Record<ItemCondition, string> = {
  new: 'Nové',
  excellent: 'Výborný',
  good: 'Dobrý',
  fair: 'Opotřebený',
  poor: 'Špatný',
  broken: 'Nefunkční',
  disposed: 'Vyřazeno',
};

export const VALUATION_LABELS: Record<ValuationType, string> = {
  purchase: 'Pořizovací cena',
  market: 'Aktuální tržní hodnota',
  replacement: 'Reprodukční hodnota',
};

export const VALUATION_HINTS: Record<ValuationType, string> = {
  purchase: 'Skutečná cena zaplacená při pořízení',
  market: 'Odhad současné prodejní ceny',
  replacement: 'Cena srovnatelné nové věci v současnosti',
};

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  once: 'Jednorázově',
  daily: 'Denně',
  weekly: 'Týdně',
  monthly: 'Měsíčně',
  quarterly: 'Čtvrtletně',
  halfyearly: 'Pololetně',
  yearly: 'Ročně',
  custom: 'Vlastní interval',
};

export const UNIT_LABELS: Record<IntervalUnit, string> = {
  days: 'dní',
  weeks: 'týdnů',
  months: 'měsíců',
  years: 'let',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  active: 'Aktivní',
  paused: 'Pozastaveno',
  done: 'Dokončeno',
};

export const CONTACT_TYPE_LABELS: Record<import('../db/types').ContactType, string> = {
  service: 'Servis',
  revision: 'Revize',
  craftsman: 'Řemeslník',
  supplier: 'Dodavatel',
  other: 'Ostatní',
};

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  maintenance: 'Pravidelná údržba',
  revision: 'Revize',
  inspection: 'Servisní prohlídka',
  repair: 'Mimořádná oprava',
};

export const SERVICE_TYPE_COLORS: Record<ServiceType, string> = {
  maintenance: '#34c759',
  revision: '#5856d6',
  inspection: '#007aff',
  repair: '#ff3b30',
};

export const DOC_CATEGORY_LABELS: Record<DocCategory, string> = {
  invoice: 'Faktura',
  receipt: 'Účtenka',
  manual: 'Návod',
  datasheet: 'Technický list',
  warranty: 'Záruční list',
  revision: 'Revizní zpráva',
  project: 'Projektová dokumentace',
  house: 'Dokumentace domu',
  service: 'Servisní protokol',
  photo: 'Fotografie',
  other: 'Ostatní',
};

/** Skupiny v centrálním archivu dokumentace. */
export const DOC_GROUPS: { key: string; label: string; cats: DocCategory[] }[] = [
  { key: 'invoices', label: 'Faktury a účtenky', cats: ['invoice', 'receipt'] },
  { key: 'manuals', label: 'Návody', cats: ['manual'] },
  { key: 'datasheets', label: 'Technické listy', cats: ['datasheet'] },
  { key: 'warranty', label: 'Záruční listy', cats: ['warranty'] },
  { key: 'revision', label: 'Revizní zprávy', cats: ['revision'] },
  { key: 'project', label: 'Projektová dokumentace', cats: ['project'] },
  { key: 'house', label: 'Dokumentace domu', cats: ['house'] },
  { key: 'service', label: 'Servisní protokoly', cats: ['service'] },
  { key: 'photos', label: 'Fotografie', cats: ['photo'] },
  { key: 'other', label: 'Ostatní', cats: ['other'] },
];

export const PALETTE = [
  '#007aff', '#34c759', '#ff9500', '#ff3b30', '#5856d6', '#af52de',
  '#ff2d55', '#30b0c7', '#ffcc00', '#a2845e', '#8e8e93', '#00c7be',
];
