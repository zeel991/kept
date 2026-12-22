import * as format from "./lib/format";
import { useHistory } from "./lib/history";

export function PaymentsPage() {
  const entries = useHistory();
  if (!entries.length) {
    return (
      <main className="alone">
        <h1>No payments yet</h1>
        <p>Payments that you make in this browser show here.</p>
        <a className="button" href="#/">
          Pay someone
        </a>
      </main>
    );
  }
  return (
    <main className="list">
      <h1>Payments</h1>
      <ul>
        {entries.map(({ id, to, amount, events, isTransfer }) => (
          <li key={id}>
            <a href={isTransfer ? format.transactionUrl(id) : `#/payment/${id}`} {...(isTransfer && { target: "_blank", rel: "noreferrer" })}>
              <b>{to}</b>
              <span>{format.dollars(BigInt(amount))}</span>
              <small>
                {events.at(-1)!.what}, {format.day(events.at(-1)!.time)}
              </small>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
