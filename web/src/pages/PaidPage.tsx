import { CaretRight, EnvelopeSimple, XLogo } from "@phosphor-icons/react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { useHistory } from "../lib/history";
import { useTrades } from "../lib/trades";
import { Coin, Line } from "../parts/bits";
import { Done } from "../parts/Done";
import { Gain } from "../parts/TradeLine";
import { useShare } from "../parts/useShare";
import { MissingPage } from "./MissingPage";

export function PaidPage({ id }: { id: string }) {
  const { payments, price } = useAccount();
  const entry = useHistory().find((one) => one.id === id && !one.isReceived);
  const sale = useTrades().trades.find((trade) => trade.hash === id);
  const share = useShare();
  if (!entry) return <MissingPage />;
  const person = format.readPerson(entry.person)!;
  const view = payments[id];
  const first = person.kind === "email" ? person.name.split(" ")[0] : person.name;
  const amount = format.dollars(BigInt(entry.amount));
  return (
    <Done
      amount={amount}
      title={`Paid to ${person.name}`}
      transaction={entry.events[0]}
      slip={
        <>
          {view?.isWaiting && (
            <Line
              icon={<span className="avatar plain">{person.kind === "email" ? <EnvelopeSimple /> : <XLogo />}</span>}
              title={`Waiting for ${first}`}
              detail={`To collect by email until ${format.date(view.terms.expires)}`}
            />
          )}
          {entry.keptXlm && (
            <a href={`#/payment/${id}`}>
              <Line
                icon={<Coin of="xlm" size={44} />}
                title={`${format.xlm(BigInt(entry.keptXlm))} kept`}
                detail={`Still yours, worth ${format.worth(BigInt(entry.keptXlm), price)}`}
                end={<CaretRight />}
              />
            </a>
          )}
          {!entry.keptXlm && !view?.isWaiting && (
            <Line
              icon={<Coin of="dollars" size={44} />}
              title="They have it already"
              detail={sale ? "Paid with XLM that you sold" : "Paid from your dollars"}
            />
          )}
          {sale && (
            <a href="#/trade">
              <Line
                icon={<Coin of="xlm" size={44} />}
                title={`${format.xlm(BigInt(sale.xlm))} sold`}
                detail={
                  <>
                    <Gain value={BigInt(sale.profit!)} /> on what it cost you
                  </>
                }
                end={<CaretRight />}
              />
            </a>
          )}
        </>
      }
    >
      {view?.isWaiting && (
        <button className="button light" onClick={() => share.run(collectLink(id), `${amount} is waiting for you`)}>
          {share.done || `Share the link with ${first}`}
        </button>
      )}
      <a className={view?.isWaiting ? "button bare" : "button light"} href="#/">
        Done
      </a>
    </Done>
  );
}

export const collectLink = (id: string) => `${location.href.split("#")[0]}#/collect/${id}`;
