import { MagnifyingGlass } from "@phosphor-icons/react";
import { useState } from "react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { stateOf, useHistory, type Entry } from "../lib/history";
import { EntryLine } from "../parts/EntryLine";

const FILTERS = ["All", "Sent", "Received", "Waiting", "Kept"] as const;

export function HistoryPage() {
  const { payments } = useAccount();
  const entries = useHistory();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");

  const matches = (entry: Entry) => {
    const state = stateOf(entry, payments[entry.id]);
    const isInFilter =
      filter === "All" ||
      (filter === "Sent"
        ? !entry.isReceived
        : filter === "Kept"
          ? Boolean(payments[entry.id]?.loan)
          : state === filter.toLowerCase());
    const words = `${entry.person} ${format.readPerson(entry.person)?.name} ${entry.note} ${format.dollars(BigInt(entry.amount))}`;
    return isInFilter && words.toLowerCase().includes(text.trim().toLowerCase());
  };
  const days = Map.groupBy(entries.filter(matches), (entry) => format.day(entry.events[0].time));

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
      {entries.length ? (
        <>
          <label className="search">
            <MagnifyingGlass />
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="People, notes or amounts"
              aria-label="Search payments"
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
              {list.map((entry) => (
                <EntryLine key={entry.id + entry.isReceived} entry={entry} view={payments[entry.id]} />
              ))}
            </section>
          ))}
          {!days.size && <p className="quiet">Nothing here matches.</p>}
        </>
      ) : (
        <p className="quiet">Payments that you make or collect in this browser show here.</p>
      )}
    </main>
  );
}
