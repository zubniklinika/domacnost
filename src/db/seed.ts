import { initAreas } from '../lib/areas';
import { db } from './db';
import type { Category, Frequency, IntervalUnit, Item, MaintenanceTask, Room } from './types';
import { nowIso, uid } from '../lib/format';

export const DEFAULT_ROOMS: { name: string; icon: string; color: string }[] = [
  { name: 'Obývací pokoj', icon: 'sofa', color: '#007aff' },
  { name: 'Kuchyně', icon: 'cookingPot', color: '#ff9500' },
  { name: 'Jídelna', icon: 'utensils', color: '#ff9500' },
  { name: 'Hlavní ložnice', icon: 'bed', color: '#5856d6' },
  { name: 'Dětské pokoje', icon: 'baby', color: '#ff2d55' },
  { name: 'Pracovna', icon: 'briefcase', color: '#8e8e93' },
  { name: 'Koupelny', icon: 'bath', color: '#30b0c7' },
  { name: 'Chodby', icon: 'door', color: '#a2845e' },
  { name: 'Šatny', icon: 'shirt', color: '#af52de' },
  { name: 'Technická místnost', icon: 'wrench', color: '#8e8e93' },
  { name: 'Garáž', icon: 'car', color: '#636366' },
  { name: 'Zahrada', icon: 'trees', color: '#34c759' },
  { name: 'Terasa', icon: 'sun', color: '#ffcc00' },
  { name: 'Bazén', icon: 'waves', color: '#007aff' },
  { name: 'Sauna', icon: 'flame', color: '#ff3b30' },
  { name: 'Vířivka', icon: 'droplets', color: '#00c7be' },
  { name: 'Ostatní', icon: 'box', color: '#8e8e93' },
];

export const DEFAULT_CATEGORIES: { name: string; icon: string; color: string }[] = [
  { name: 'Nábytek', icon: 'armchair', color: '#a2845e' },
  { name: 'Elektronika a IT', icon: 'laptop', color: '#007aff' },
  { name: 'Domácí spotřebiče', icon: 'washing', color: '#5856d6' },
  { name: 'Kuchyňské vybavení', icon: 'cookingPot', color: '#ff9500' },
  { name: 'Osvětlení', icon: 'lightbulb', color: '#ffcc00' },
  { name: 'Audio a video', icon: 'tv', color: '#af52de' },
  { name: 'Sportovní vybavení', icon: 'dumbbell', color: '#ff2d55' },
  { name: 'Zahradní technika', icon: 'tractor', color: '#34c759' },
  { name: 'Bazén a bazénová technologie', icon: 'waves', color: '#30b0c7' },
  { name: 'Vířivka', icon: 'droplets', color: '#00c7be' },
  { name: 'Sauna', icon: 'flame', color: '#ff3b30' },
  { name: 'Vytápění a chlazení', icon: 'thermometer', color: '#ff6b35' },
  { name: 'Vzduchotechnika a rekuperace', icon: 'wind', color: '#64d2ff' },
  { name: 'Elektroinstalace', icon: 'zap', color: '#ff9f0a' },
  { name: 'Zabezpečení a chytrá domácnost', icon: 'shield', color: '#636366' },
  { name: 'Pergola a venkovní vybavení', icon: 'tent', color: '#8e8e93' },
  { name: 'Dekorace', icon: 'sparkles', color: '#ff375f' },
  { name: 'Ostatní', icon: 'package', color: '#8e8e93' },
];

/** Vytvoří výchozí místnosti a kategorie, pokud databáze žádné nemá. */
export async function ensureBaseStructure(): Promise<void> {
  await db.transaction('rw', db.rooms, db.categories, db.settings, async () => {
    const seeded = await db.settings.get('baseSeeded');
    if (seeded) return;
    const ts = nowIso();
    if ((await db.rooms.count()) === 0) {
      await db.rooms.bulkAdd(
        DEFAULT_ROOMS.map<Room>((r, i) => ({ id: uid(), ...r, parentId: null, order: i, createdAt: ts, updatedAt: ts, archived: 0 })),
      );
    }
    if ((await db.categories.count()) === 0) {
      await db.categories.bulkAdd(
        DEFAULT_CATEGORIES.map<Category>((c, i) => ({ id: uid(), ...c, parentId: null, order: i, createdAt: ts, updatedAt: ts, archived: 0 })),
      );
    }
    await db.settings.put({ key: 'baseSeeded', value: ts });
  });
}

interface SeedItem {
  key: string;
  name: string;
  brand?: string;
  model?: string;
  category: string;
  room: string;
  note?: string;
  fields?: [string, string][];
}

interface SeedTask {
  title: string;
  item?: string; // klíč SeedItem
  room: string;
  category: string;
  area?: string;
  frequency: Frequency;
  customInterval?: number;
  customUnit?: IntervalUnit;
  description?: string;
}

/**
 * Výchozí návrh zařízení a oblastí domu dle zadání.
 * Záměrně BEZ cen, výrobních čísel a dat nákupu – ty doplní uživatel.
 * Úkoly údržby nemají termín: uživatel jej nastaví sám (zobrazí se ve skupině „Bez termínu“).
 */
const SEED_ITEMS: SeedItem[] = [
  { key: 'house', name: 'Rodinný dům', category: 'Ostatní', room: 'Ostatní', fields: [['Užitná plocha', 'přibližně 500 m²']] },
  { key: 'hp1', name: 'Tepelné čerpadlo 1', category: 'Vytápění a chlazení', room: 'Technická místnost' },
  { key: 'hp2', name: 'Tepelné čerpadlo 2', category: 'Vytápění a chlazení', room: 'Technická místnost' },
  { key: 'floor', name: 'Podlahové vytápění', category: 'Vytápění a chlazení', room: 'Ostatní', note: 'Rozvody podlahového vytápění v celém domě.' },
  { key: 'dhw', name: 'Ohřev vody tepelným čerpadlem', category: 'Vytápění a chlazení', room: 'Technická místnost' },
  { key: 'lossnay1', name: 'Rekuperační jednotka Lossnay 1', brand: 'Mitsubishi Electric', model: 'Lossnay', category: 'Vzduchotechnika a rekuperace', room: 'Technická místnost' },
  { key: 'lossnay2', name: 'Rekuperační jednotka Lossnay 2', brand: 'Mitsubishi Electric', model: 'Lossnay', category: 'Vzduchotechnika a rekuperace', room: 'Technická místnost' },
  { key: 'lossnay3', name: 'Rekuperační jednotka Lossnay 3', brand: 'Mitsubishi Electric', model: 'Lossnay', category: 'Vzduchotechnika a rekuperace', room: 'Technická místnost' },
  { key: 'pool', name: 'Bazén', category: 'Bazén a bazénová technologie', room: 'Bazén', fields: [['Rozměry', '8 × 4 × 1,2 m'], ['Objem', 'přibližně 32 m³']] },
  { key: 'poolFilter', name: 'Filtrační systém bazénu', category: 'Bazén a bazénová technologie', room: 'Bazén' },
  { key: 'poolTech', name: 'Bazénová technologie', category: 'Bazén a bazénová technologie', room: 'Bazén' },
  { key: 'spa', name: 'Vířivka HANSCRAFT OKI', brand: 'HANSCRAFT', model: 'OKI', category: 'Vířivka', room: 'Vířivka', fields: [['Objem', '1 000 l']] },
  { key: 'sauna', name: 'Sauna', category: 'Sauna', room: 'Sauna' },
  { key: 'lawn', name: 'Trávník', category: 'Ostatní', room: 'Zahrada', fields: [['Plocha', 'přibližně 300 m²']] },
  { key: 'irrigation', name: 'Automatická závlaha', category: 'Zahradní technika', room: 'Zahrada' },
  { key: 'mower', name: 'Robotická sekačka', category: 'Zahradní technika', room: 'Zahrada' },
  { key: 'pergola', name: 'Pergola Renson', brand: 'Renson', category: 'Pergola a venkovní vybavení', room: 'Terasa', fields: [['Rozměry', '8 × 4 m']] },
  { key: 'hue', name: 'Venkovní osvětlení Philips Hue', brand: 'Philips', model: 'Hue', category: 'Osvětlení', room: 'Zahrada' },
  { key: 'terrace', name: 'Terasa a venkovní nábytek', category: 'Pergola a venkovní vybavení', room: 'Terasa' },
];

const SEED_TASKS: SeedTask[] = [
  { title: 'Pravidelný servis tepelného čerpadla 1', item: 'hp1', room: 'Technická místnost', category: 'Vytápění a chlazení', frequency: 'yearly' },
  { title: 'Pravidelný servis tepelného čerpadla 2', item: 'hp2', room: 'Technická místnost', category: 'Vytápění a chlazení', frequency: 'yearly' },
  { title: 'Výměna filtrů – Lossnay 1', item: 'lossnay1', room: 'Technická místnost', category: 'Vzduchotechnika a rekuperace', frequency: 'halfyearly' },
  { title: 'Výměna filtrů – Lossnay 2', item: 'lossnay2', room: 'Technická místnost', category: 'Vzduchotechnika a rekuperace', frequency: 'halfyearly' },
  { title: 'Výměna filtrů – Lossnay 3', item: 'lossnay3', room: 'Technická místnost', category: 'Vzduchotechnika a rekuperace', frequency: 'halfyearly' },
  { title: 'Čištění bazénu a kontrola vody', item: 'pool', room: 'Bazén', category: 'Bazén a bazénová technologie', frequency: 'weekly', description: 'pH, chlor, čištění dna a stěn, skimmer.' },
  { title: 'Kontrola filtrace bazénu', item: 'poolFilter', room: 'Bazén', category: 'Bazén a bazénová technologie', frequency: 'monthly' },
  { title: 'Údržba vody ve vířivce', item: 'spa', room: 'Vířivka', category: 'Vířivka', frequency: 'weekly' },
  { title: 'Kontrola technologie vířivky', item: 'spa', room: 'Vířivka', category: 'Vířivka', frequency: 'quarterly' },
  { title: 'Kontrola a údržba sauny', item: 'sauna', room: 'Sauna', category: 'Sauna', frequency: 'quarterly' },
  { title: 'Sezónní údržba zahrady', room: 'Zahrada', category: 'Zahradní technika', area: 'Zahrada', frequency: 'quarterly' },
  { title: 'Kontrola systému závlahy', item: 'irrigation', room: 'Zahrada', category: 'Zahradní technika', frequency: 'halfyearly' },
  { title: 'Zazimování závlahy', item: 'irrigation', room: 'Zahrada', category: 'Zahradní technika', frequency: 'yearly', description: 'Uzavřít vodu, vypustit a profouknout potrubí, uklidit řídicí jednotku.' },
  { title: 'Jarní zprovoznění závlahy', item: 'irrigation', room: 'Zahrada', category: 'Zahradní technika', frequency: 'yearly', description: 'Otevřít vodu, zkontrolovat trysky a těsnost, nastavit program.' },
  { title: 'Zazimování bazénu', item: 'pool', room: 'Bazén', category: 'Bazén a bazénová technologie', frequency: 'yearly', description: 'Snížit hladinu, vypustit technologii, zimní chemie, zakrytí.' },
  { title: 'Jarní zprovoznění bazénu', item: 'pool', room: 'Bazén', category: 'Bazén a bazénová technologie', frequency: 'yearly', description: 'Odkrytí, vyčištění, napuštění, spuštění filtrace a úprava vody.' },
  { title: 'Servis robotické sekačky', item: 'mower', room: 'Zahrada', category: 'Zahradní technika', frequency: 'yearly' },
  { title: 'Čištění a kontrola pergoly', item: 'pergola', room: 'Terasa', category: 'Pergola a venkovní vybavení', frequency: 'halfyearly' },
  { title: 'Kontrola venkovního osvětlení', item: 'hue', room: 'Zahrada', category: 'Osvětlení', frequency: 'yearly' },
  { title: 'Revize elektroinstalace', room: 'Technická místnost', category: 'Elektroinstalace', area: 'Elektroinstalace domu', frequency: 'custom', customInterval: 5, customUnit: 'years', description: 'Interval upravte podle poslední revizní zprávy.' },
];

/** Předvyplní výchozí zařízení a plán údržby. Lze spustit opakovaně – duplicity se přeskočí. */
export async function seedHouseDevices(): Promise<{ items: number; tasks: number }> {
  await ensureBaseStructure();
  const r = await db.transaction('rw', [db.rooms, db.categories, db.items, db.tasks, db.activity, db.settings], async () => {
    const rooms = await db.rooms.toArray();
    const cats = await db.categories.toArray();
    const existing = await db.items.toArray();
    const ts = nowIso();
    const roomId = (n: string) => rooms.find((r) => r.name === n && !r.archived)?.id ?? null;
    const catId = (n: string) => cats.find((c) => c.name === n && !c.parentId && !c.archived)?.id ?? null;
    const keyToId: Record<string, string> = {};
    let itemsAdded = 0;
    for (const s of SEED_ITEMS) {
      const dup = existing.find((e) => e.name === s.name && !e.archived);
      if (dup) { keyToId[s.key] = dup.id; continue; }
      const item: Item = {
        id: uid(), name: s.name, brand: s.brand, model: s.model,
        categoryId: catId(s.category), roomId: roomId(s.room), note: s.note,
        customFields: (s.fields ?? []).map(([key, value]) => ({ key, value })),
        condition: undefined, createdAt: ts, updatedAt: ts, archived: 0,
      };
      await db.items.add(item);
      keyToId[s.key] = item.id;
      itemsAdded++;
    }
    const existingTasks = await db.tasks.toArray();
    let tasksAdded = 0;
    for (const t of SEED_TASKS) {
      if (existingTasks.some((e) => e.title === t.title && !e.archived)) continue;
      const task: MaintenanceTask = {
        id: uid(), title: t.title, description: t.description, itemId: t.item ? keyToId[t.item] ?? null : null,
        area: t.area, roomId: roomId(t.room), categoryId: catId(t.category), frequency: t.frequency,
        customInterval: t.customInterval, customUnit: t.customUnit, status: 'active',
        createdAt: ts, updatedAt: ts, archived: 0,
      };
      await db.tasks.add(task);
      tasksAdded++;
    }
    await db.activity.add({ id: uid(), at: ts, entity: 'item', text: `Předvyplněna struktura domu (${itemsAdded} položek, ${tasksAdded} úkolů údržby)` });
    await db.settings.put({ key: 'houseSeeded', value: ts });
    return { items: itemsAdded, tasks: tasksAdded };
  });
  await initAreas();
  return r;
}
