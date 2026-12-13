import { useLiveQuery } from 'dexie-react-hooks';
import { HandCoins } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Empty, List, Page, PageHeader, Row } from '../../components/ui';
import { db } from '../../db/db';
import { fmtDate, fmtMoney } from '../../lib/format';
import { lineTotals } from '../../lib/buyer';

export default function BuyerLists() {
  const nav = useNavigate();
  const lists = useLiveQuery(async () => (await db.buyerLists.toArray()).filter((l) => !l.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), []);
  return (
    <Page>
      <PageHeader back="/inventar" title="Pro kupce" subtitle="Soupisy vybavení pro budoucího kupce" />
      {lists && lists.length === 0 ? (
        <div className="mt-4">
          <Empty icon={<HandCoins size={24} />} title="Zatím žádný soupis"
            text="V Inventáři klepněte na ikonu výběru, označte jednotlivé položky nebo celé místnosti a kategorie a zvolte „Pro kupce“."
            action={<button className="btn-primary" onClick={() => nav('/inventar?podle=rooms')}>Otevřít inventář</button>} />
        </div>
      ) : (
        <List className="mt-3">
          {(lists ?? []).map((l) => {
            const t = lineTotals(l.lines);
            return (
              <Row key={l.id} icon={<HandCoins size={17} />} iconColor="#34c759" onClick={() => nav(`/kupci/${l.id}`)}
                title={l.name}
                subtitle={[`${t.count} položek`, l.buyer, `stav k ${fmtDate(l.snapshotAt.slice(0, 10))}`].filter(Boolean).join(' · ')}
                right={<div><div className="text-ios-label">{fmtMoney(l.askingPrice ?? t.market)}</div><div className="text-[11px]">{l.askingPrice != null ? 'cena pro kupce' : 'aktuální hodnota'}</div></div>} />
            );
          })}
        </List>
      )}
    </Page>
  );
}
