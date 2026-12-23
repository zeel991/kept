import { MagnifyingGlass } from "@phosphor-icons/react";
import { useState } from "react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { useFollows, type Follow } from "../lib/follows";
import { stateOf, useHistory, type Entry } from "../lib/history";
import { useTrades, type Trade } from "../lib/trades";
import { EntryLine } from "../parts/EntryLine";
import { FollowLine, followName } from "../parts/FollowLine";
import { TradeLine, tradeName } from "../parts/TradeLine";

const FILTERS = ["All", "Sent", "Received", "Trades", "Waiting", "Loans"] as const;

export function HistoryPage() {
  const { payments } = useAccount();
  const entries = useHistory();
  const { trades } = useTrades();
  const follows = useFollows();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");

  const matches = (entry: Entry) => {
    const state = stateOf(entry, payments[entry.id]);
    const isInFilter =
      filter === "All" ||
      (filter === "Sent"
        ? !entry.isReceived
        : filter === "Loans"
          ? Boolean(payments[entry.id]?.loan)
          : state === filter.toLowerCase());
    const words = `${entry.person} ${format.readPerson(entry.person)?.name} ${entry.note} ${format.dollars(BigInt(entry.amount))}`;
    return isInFilter && has(words);
  };
  const has = (words: string) => words.toLowerCase().includes(text.trim().toLowerCase());
  const paid = new Set(entries.flatMap(({ events }) => events.map(({ hash }) => hash)));
  // Everyone sees a sale that paid someone as that payment. Only the trades list has it as a sale.
  const isShown = (trade: Trade) =>
    (filter === "Trades" || (filter === "All" && !paid.has(trade.hash))) &&
    has(`${tradeName(trade)} ${format.dollars(BigInt(trade.dollars))}`);
  const isListed = (follow: Follow) =>
    (filter === "Trades" || (filter === "All" && !paid.has(follow.hash))) &&
    has(`${followName(follow)} ${format.dollars(BigInt(follow.brought ?? follow.dollars))}`);
  const lines = [
    ...entries.filter(matches).map((entry) => ({
      time: entry.events[0].time,
      line: <EntryLine key={entry.id + entry.isReceived} entry={entry} view={payments[entry.id]} />,
    })),
    ...trades.filter(isShown).map((trade) => ({ time: trade.time, line: <TradeLine key={trade.hash} trade={trade} /> })),
    ...follows
      .filter(isListed)
      .map((follow) => ({ time: follow.time, line: <FollowLine key={follow.hash} follow={follow} /> })),
  ].sort((a, b) => b.time - a.time);
  const days = Map.groupBy(lines, ({ time }) => format.day(time));

  const thisMonth = new Date().setDate(1);
  const monthStart = new Date(thisMonth).setHours(0, 0, 0, 0) / 1000;
  const sum = (isReceived: boolean) =>
    entries
      .filter((entry) => entry.isReceived === isReceived && entry.events[0].time >= monthStart)
      .reduce((total, { amount }) => total + BigInt(amount), 0n);
  const month = new Date().toLocaleDateString("en-US", { month: "long" });
  return (
    <main className="page tab history">
      <h1>History</h1>
      {entries.length || trades.length || follows.length ? (
        <>
          <label className="search">
            <MagnifyingGlass />
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="People, notes or amounts"
              aria-label="Search"
            />
          </label>
          <div className="filters">
            {FILTERS.map((name) => (
              <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="sums">
            <p>
              Paid in {month}
              <strong>{format.dollars(sum(false))}</strong>
            </p>
            <p>
              Received
              <strong>{format.dollars(sum(true))}</strong>
            </p>
          </div>
          {[...days].map(([day, list]) => (
            <section key={day}>
              <h2>{day}</h2>
              {list.map(({ line }) => line)}
            </section>
          ))}
          {!days.size && <p className="quiet">Nothing here matches.</p>}
        </>
      ) : (
        <p className="quiet">Your payments and trades in this browser show here.</p>
      )}
    </main>
  );
}
