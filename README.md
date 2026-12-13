# DOMÁCNOST

Offline webová aplikace (PWA) pro správu rodinného domu: inventář a jeho ocenění, místnosti, plán údržby, servis a opravy, archiv dokumentace, historie a statistiky, QR štítky a zálohování.

Všechna data a přílohy se ukládají **pouze lokálně v zařízení** (IndexedDB). Aplikace nepoužívá žádný server, placenou databázi ani placené API. Je samostatná a má vlastní databázi `domacnost-db` – nesdílí data s aplikací RODINA.

## Spuštění

```bash
npm install
npm run dev        # vývojový server
npm test           # jednotkové a integrační testy (Vitest + fake-indexeddb)
npm run build      # typová kontrola + produkční sestavení do dist/
npm run preview    # náhled produkčního sestavení (včetně service workeru)
```

## Nasazení na GitHub Pages

1. Vytvořte samostatný repozitář (např. `domacnost`) a nahrajte do něj tento kód.
2. V repozitáři: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Každý push do větve `main` spustí `.github/workflows/deploy.yml`: `npm ci`, testy, sestavení s `BASE_PATH=/<název-repozitáře>/` a nasazení.
4. Aplikace poběží na `https://<uživatel>.github.io/<repozitář>/` (HTTPS zajišťuje GitHub Pages).
5. Na iPhonu/iPadu: otevřít v Safari → Sdílet → **Přidat na plochu**.

Do repozitáře se dostává pouze zdrojový kód. Data domu, fotografie, dokumenty ani zálohy se nikdy neodesílají na GitHub; `.gitignore` navíc vylučuje `*.zip`, `backups/` a `private/`.

Ikony PWA se generují z `public/favicon.svg` příkazem `npm run icons` (vyžaduje Playwright).

---

## Přehled dokončených funkcí

| Modul | Funkce |
|---|---|
| **Přehled domu** | počet položek, pořizovací / aktuální / reprodukční hodnota, údržba po termínu, dnes a tento týden (s rychlým dokončením), blížící se servisní prohlídky, hodnota podle místností, položky podle kategorií, poslední aktivity, upozornění na chybějící zálohu, předvyplnění struktury domu |
| **Inventář** | seznam nebo karty; zobrazení vše / podle místností / podle kategorií; hledání (bez diakritiky) podle názvu, značky, modelu, výrobního a sériového čísla, kategorie, místnosti a vlastních polí; filtr podle místnosti (včetně podřízených prostor), kategorie, stavu a záruky; řazení; hromadný přesun mezi místnostmi a hromadná změna kategorie |
| **Karta položky** | všechny požadované údaje, vlastní pole, více fotografií (titulní fotka), přílohy (faktura, účtenka, návod, technický list, záruční list, servisní dokumentace…), plán údržby, servisní historie, duplikování, přesun, QR kód, archivace / obnovení / trvalé smazání s potvrzením |
| **Oceňování** | tři oddělené hodnoty (pořizovací, tržní, reprodukční), historie ocenění (datum, hodnota, typ, poznámka), graf vývoje u položky, celkové hodnoty podle místností a kategorií; hodnoty se **nikdy nesnižují automaticky** |
| **Místnosti** | 17 výchozích místností, přidání / přejmenování / smazání (s přesunem položek), podřízené prostory, barva, ikona, fotografie, pořadí, počet položek a hodnota |
| **Kategorie** | 18 výchozích kategorií, podkategorie, vlastní názvy, barvy, ikony, pořadí, smazání s přeřazením položek |
| **Údržba** | úkoly vázané na zařízení, oblast, místnost a kategorii; frekvence jednorázově / denně / týdně / měsíčně / čtvrtletně / pololetně / ročně / vlastní interval; po dokončení automatický výpočet dalšího termínu s možností ručního přepsání; záznam provedení (datum, činnost, náklady, poznámka, fotografie, osoba); přehled po termínu / dnes / tento týden / tento měsíc / nadcházející / bez termínu / dokončené; filtry podle kategorie, zařízení, místnosti a osoby; pozastavení; historie zůstává zachována |
| **Servis a opravy** | zásahy přiřazené k zařízení; typ (pravidelná údržba, revize, servisní prohlídka, mimořádná oprava), firma, technik, závada, oprava, náklady, faktura a fotografie, záruka na opravu, další doporučený servis; kompletní servisní historie zařízení; kontakty servisních firem |
| **Dokumenty** | centrální archiv v 9 kategoriích + fotografie; nahrání (PDF, JPG, PNG, HEIC, DOCX, XLSX…), přejmenování, přesun mezi kategoriemi, propojení s položkou, úkolem údržby, servisním záznamem a místností, vyhledávání, archivace a trvalé smazání |
| **Historie a statistiky** | vývoj hodnoty inventáře, hodnota podle místností a kategorií, náklady podle období (roky / měsíce), kategorií a zařízení, historie údržby, oprav, servisu, nákladů a ocenění; tabulkové zobrazení, export CSV (středník + BOM pro český Excel), tisk |
| **QR kódy** | generování lokálně (knihovna `qrcode`, bez externího API), odkaz `#/i/<id>` otevře kartu zařízení; tisk štítků ve 3 velikostech, s počtem kopií |
| **Globální vyhledávání** | inventář, místnosti, kategorie, údržba, servis, dokumenty |
| **Archiv** | obnovení nebo trvalé smazání (s opsáním potvrzovacího slova) |
| **Zálohování** | kompletní ZIP export, export fotografií a dokumentů, import s kontrolou, volitelné šifrování heslem |
| **Stabilita** | validace formulářů, kontrola kapacity úložiště a varování nad 80 %, žádost o trvalé úložiště, kontrola a oprava integrity databáze, chybová hranice UI, upozornění na novou verzi |

Předvyplnění domu (tlačítko na přehledu nebo v nastavení) vytvoří 19 záznamů (dům ~500 m², 2 tepelná čerpadla, podlahové vytápění, ohřev vody TČ, 3× Mitsubishi Lossnay, bazén 8 × 4 × 1,2 m ~32 m³, filtrace, bazénová technologie, vířivka HANSCRAFT OKI 1 000 l, sauna, trávník ~300 m², závlaha, robotická sekačka, pergola Renson 8 × 4 m, osvětlení Philips Hue, terasa a nábytek) a 16 úkolů údržby. **Bez cen, výrobních čísel, dat nákupu a termínů** – vše se doplní ručně. Opakované spuštění nevytváří duplicity.

## Databázová struktura

Dexie.js nad IndexedDB, databáze `domacnost-db`, schéma v1 (`src/db/db.ts`, typy v `src/db/types.ts`).

| Tabulka | Obsah | Indexy |
|---|---|---|
| `rooms` | místnosti a podřízené prostory (`parentId`), ikona, barva, fotografie, pořadí | `parentId, archived, order` |
| `categories` | kategorie a podkategorie (`parentId`), barva, ikona | `parentId, archived, order` |
| `items` | inventář: identifikace, kategorie/podkategorie, místnost, umístění, pořízení, 3 hodnoty, datum ocenění, záruka, stav, poznámka, titulní foto, `customFields[]` | `name, categoryId, subcategoryId, roomId, archived, purchaseDate, updatedAt` |
| `valuations` | historie ocenění: `itemId, date, type (purchase/market/replacement), value, note` | `itemId, date, type, [itemId+type]` |
| `tasks` | plán údržby: zařízení/oblast, místnost, kategorie, frekvence (+ vlastní interval), poslední/další termín, osoba, náklady, stav | `itemId, roomId, categoryId, nextDue, status, archived, assignee` |
| `taskLogs` | záznamy provedení: datum, činnost, náklady, poznámka, osoba | `taskId, date` |
| `services` | servisní zásahy: datum, zařízení, typ, firma, technik, závada, oprava, náklady, záruka, další servis | `itemId, contactId, date, type, archived, nextServiceDate` |
| `contacts` | servisní firmy | `name, archived` |
| `documents` | metadata dokumentů a fotografií + vazby `itemId / taskId / taskLogId / serviceId / roomId` | všechny vazby, `category, date, archived` |
| `files` | binární obsah (Blob), název, MIME, velikost, SHA-256 | `id` |
| `activity` | poslední aktivity | `at, entity, entityId` |
| `settings` | klíč–hodnota (datum poslední zálohy, příznaky předvyplnění) | `key` |

Všechny zápisy jdou přes `src/lib/repo.ts`, který konzistentně doplňuje časová razítka, historii ocenění a aktivity. Mazání důležitých záznamů je ve výchozím stavu **archivace** (`archived = 1`); trvalé smazání je dostupné jen z archivu nebo detailu archivovaného záznamu a vyžaduje opsání potvrzovacího slova.

**Migrace:** každá změna schématu se přidá jako nové `db.version(n+1).stores(...).upgrade(...)`; stávající data se transformují, nikdy nemažou. Konstanta `SCHEMA_VERSION` se zapisuje do manifestu záloh. Při upgradu v jiné záložce se spojení korektně uzavře a uživateli se nabídne obnovení.

## Způsob ukládání

- Data i přílohy (fotografie, PDF…) v IndexedDB prohlížeče, v zařízení uživatele.
- Velké fotografie (> 1,5 MB) se při uložení zmenší na max. 2560 px (JPEG 86 %) pro úsporu místa; ostatní soubory beze změny.
- Změny se ukládají ihned (každá akce je transakce Dexie).
- Při startu aplikace žádá o **trvalé úložiště** (`navigator.storage.persist()`), v nastavení je přehled využití a kvóty.
- Aplikace funguje plně offline: service worker (Workbox, `vite-plugin-pwa`) přednačte celou aplikaci. Aktualizace se nenainstaluje potichu – zobrazí se výzva „Aktualizovat“ a data zůstanou zachována.

## Způsob zálohování

Nastavení → **Vytvořit zálohu**. Formát ZIP:

```
manifest.json        formát, verze aplikace a schématu, datum, počty záznamů v tabulkách,
                     počet a velikost příloh, SHA-256 všech souborů v archivu
data/<tabulka>.json  záznamy každé tabulky (u files jen metadata)
files/<id>           binární obsah příloh
```

- **Šifrování heslem (volitelné):** PBKDF2-SHA256 (310 000 iterací) → AES-GCM 256. Šifrovaná záloha obsahuje `manifest.json` bez kontrolních součtů a `payload.bin` (zašifrovaný vnitřní ZIP). Heslo se nikam neukládá.
- **Obnova:** výběr souboru → kontrola formátu a verze schématu (záloha z novějšího schématu je odmítnuta) → dešifrování → ověření SHA-256 každého souboru → souhrn → potvrzení opsáním slova `OBNOVIT` → přepsání v jediné transakci (při chybě se nic nezmění).
- **Export fotografií a dokumentů** zvlášť – ZIP se složkami podle kategorií a čitelnými názvy.
- **Uložení:** na počítači systémový dialog „Uložit jako“ (Chrome/Edge) nebo stažení; na iPhonu/iPadu tlačítko **Sdílet → Uložit do Souborů → iCloud Drive**.

> **Důležité:** jde o **ruční** zálohu do souboru, nikoli o automatickou synchronizaci s iCloudem. PWA nemá přístup ke CloudKit ani k iCloud Drive na pozadí.

## Testování

- `npm test`: výpočet termínů a skupin údržby, předvyplnění bez duplicit a bez smyšlených údajů, historie ocenění, duplikace, mazání místností s přesunem, vývoj hodnoty, dokončení úkolu, export → import se soubory, šifrování (špatné heslo, chybějící heslo), detekce poškozeného souboru, odmítnutí novějšího schématu a cizího ZIP.
- End-to-end v Chromiu (Playwright, mimo repozitář): předvyplnění, validace formuláře, nová položka s fotografií, ocenění, dokončení údržby, servisní zásah, statistiky, vyhledávání, QR, šifrovaná záloha → smazání všech dat → obnova (hodnoty i fotografie obnoveny), registrace service workeru a načtení offline, nasazení s podsložkou `/domacnost/`; zobrazení iPhone i desktop. Bez chyb v konzoli.

## Známá technická omezení

- **Data jsou v jednom zařízení / prohlížeči.** iPhone, iPad a počítač mají každý vlastní databázi; přenos mezi nimi je pouze přes zálohu a obnovu (obnova data nahradí, neslučuje).
- **Safari (iOS/macOS)** může smazat data webu, který se 7 dní nepoužil a **není přidán na plochu**. Aplikaci je proto nutné přidat na plochu a pravidelně zálohovat.
- **Kapacita** úložiště určuje prohlížeč (typicky stovky MB až jednotky GB); velké PDF a videa rychle zaplní místo.
- **QR štítky** obsahují odkaz na kartu položky; otevřou ji jen v zařízení, kde jsou data uložena. Na iPhonu se odkaz z fotoaparátu otevře v Safari – pokud je aplikace přidána na plochu, má Safari oddělené úložiště od aplikace na ploše; spolehlivější je skenovat a otevírat v prohlížeči, ve kterém aplikaci používáte.
- **HEIC** fotografie z iPhonu se uloží, ale náhled zobrazí jen Safari; ostatní prohlížeče je nabídnou ke stažení.
- **Velké zálohy** se zpracovávají v paměti; u záloh o velikosti několika GB může mobilní prohlížeč selhat – fotografie lze exportovat zvlášť.
- **Uložení souboru dialogem** je dostupné jen v prohlížečích Chromium; Safari a Firefox soubor stáhnou nebo nabídnou sdílení.
- Vlastní pole jsou na úrovni položky (dvojice název–hodnota s našeptávačem názvů); nejde o globálně typované formulářové schéma.
- Automatické snižování hodnot (odpisy) záměrně není implementováno – nová ocenění zadává uživatel.
