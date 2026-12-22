import { useFollows } from "../lib/follows";
import * as format from "../lib/format";
import { EVENT_NAMES, useHistory } from "../lib/history";
import { useTrades } from "../lib/trades";
import { Avatar, Coin, Line, TopBar } from "../parts/bits";
import { sideOf } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { tradeName } from "../parts/TradeLine";

/** Everything that happened, newest first, each with its transaction. */
export function ActivityPage() {
  const payments = useHistory().flatMap(({ events, person, amount }) =>
    events.map((event) => ({
      ...event,
      icon: <Avatar person={format.readPerson(person)!} />,
      title: EVENT_NAMES[event.what],
      detail: `${format.dollars(BigInt(amount))} ${event.what === "received" ? "from" : "to"} ${format.readPerson(person)!.name}`,
    })),
  );
  // A sale that pays or settles something is one transaction, and one line here.
  const trades = useTrades()
    .trades.filter(({ hash }) => !payments.some((event) => event.hash === hash))
    .map((trade) => ({
      ...trade,
      icon: <Coin of="xlm" size={44} />,
      title: tradeName(trade),
      detail: `For ${format.dollars(BigInt(trade.dollars))}`,
    }));
  const follows = useFollows()
    .filter(({ hash }) => !payments.some((event) => event.hash === hash))
    .map((follow) => ({
      ...follow,
      icon: <MarketIcon symbol={follow.market} />,
      title: { opened: "Opened a trade", closed: "Closed a trade", paid: "Paid from a trade" }[follow.what],
      detail: `${sideOf(follow.market, follow.isUp)}, ${format.dollars(BigInt(follow.brought ?? follow.dollars))}`,
    }));
  const events = [...payments, ...trades, ...follows].sort((a, b) => b.time - a.time);
  return (
    <>
      <TopBar title="Activity" />
      <main className="page">
        {events.map(({ icon, title, detail, hash, time }, index) => (
          <a key={hash + index} href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
            <Line icon={icon} title={title} detail={`${detail}, ${format.day(time)}`} />
          </a>
        ))}
        {!events.length && <p className="quiet">Nothing has happened yet.</p>}
      </main>
    </>
  );
}
