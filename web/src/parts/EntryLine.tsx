import type { PaymentView } from "../lib/chain";
import * as format from "../lib/format";
import { useFollows } from "../lib/follows";
import { marketOf } from "../lib/trading";
import { STATE_NAMES, stateOf, type Entry } from "../lib/history";
import { Amount, Avatar, Line } from "./bits";

/** One payment in a list. */
export function EntryLine({ entry, view }: { entry: Entry; view?: PaymentView }) {
  const person = format.readPerson(entry.person)!;
  const state = stateOf(entry, view);
  const { time } = entry.events[0];
  const from = useFollows().find(({ hash }) => hash === entry.id);
  const link =
    entry.isReceived
      ? { href: format.transactionUrl(entry.events[0].hash), target: "_blank", rel: "noreferrer" }
      : { href: entry.isTransfer ? `#/paid/${entry.id}` : `#/payment/${entry.id}` };
  return (
    <a {...link}>
      <Line
        icon={<Avatar person={person} />}
        title={person.name}
        detail={entry.note || `${format.day(time)}, ${format.time(time)}${from ? `, from ${marketOf(from.market)!.name}` : ""}`}
        end={
          <Amount
            value={`${entry.isReceived ? "+" : ""}${format.dollars(BigInt(entry.amount))}`}
            detail={<span className={state}>{STATE_NAMES[state]}</span>}
            isIn={entry.isReceived}
          />
        }
      />
    </a>
  );
}
