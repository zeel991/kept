import * as format from "../lib/format";
import { EVENT_NAMES, useHistory } from "../lib/history";
import { Avatar, Line, TopBar } from "../parts/bits";

/** Everything that happened, newest first, each with its transaction. */
export function ActivityPage() {
  const events = useHistory()
    .flatMap(({ events, person, amount }) => events.map((event) => ({ ...event, amount, person: format.readPerson(person)! })))
    .sort((a, b) => b.time - a.time);
  return (
    <>
      <TopBar title="Activity" />
      <main className="page">
        {events.map(({ what, hash, time, person, amount }, index) => (
          <a key={hash + index} href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
            <Line
              icon={<Avatar person={person} />}
              title={EVENT_NAMES[what]}
              detail={`${format.dollars(BigInt(amount))} ${what === "received" ? "from" : "to"} ${person.name}, ${format.day(time)}`}
            />
          </a>
        ))}
        {!events.length && <p className="quiet">Nothing has happened yet.</p>}
      </main>
    </>
  );
}
