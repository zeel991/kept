import { useAccount } from "../account";
import * as format from "../lib/format";
import { isOpen, useHistory } from "../lib/history";
import { Amount, Avatar, Line } from "../parts/bits";
import { PriceRange } from "../parts/PriceRange";

export function KeptPage() {
  const { payments, price } = useAccount();
  const kept = useHistory()
    .filter(isOpen)
    .flatMap((entry) => {
      const loan = payments[entry.id]?.loan;
      return loan ? [{ entry, loan }] : [];
    });
  const total = kept.reduce((sum, { loan }) => sum + loan.xlm, 0n);
  const owed = kept.reduce((sum, { loan }) => sum + loan.owed, 0n);
  return (
    <main className="page tab">
      <h1>Kept</h1>
      {kept.length ? (
        <>
          <p className="total">
            <strong>{format.xlm(total)}</strong>
            Worth {format.worth(total, price)}, behind {format.dollars(owed)} you owe
          </p>
          {kept.map(({ entry, loan }) => {
            const person = format.readPerson(entry.person)!;
            return (
              <a className="panel" key={entry.id} href={`#/payment/${entry.id}`}>
                <Line
                  icon={<Avatar person={person} />}
                  title={format.xlm(loan.xlm)}
                  detail={`For ${format.dollars(BigInt(entry.amount))} to ${person.name}`}
                  end={<Amount value={format.worth(loan.xlm, price)} />}
                />
                <PriceRange limits={loan.limits} price={price} />
              </a>
            );
          })}
        </>
      ) : (
        <p className="quiet">When you pay and keep your XLM, the part that is set aside shows here.</p>
      )}
    </main>
  );
}
