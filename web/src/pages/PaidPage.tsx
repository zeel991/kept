import { CaretRight, EnvelopeSimple, XLogo } from "@phosphor-icons/react";
import { useAccount } from "../account";
import { profitOf, useFollows } from "../lib/follows";
import * as format from "../lib/format";
import { useHistory } from "../lib/history";
import { useTrades } from "../lib/trades";
import { Coin, Line } from "../parts/bits";
import { sideOf } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { Done } from "../parts/Done";
import { NextStep, useGuide } from "../parts/Guide";
import { Gain } from "../parts/TradeLine";
import { useShare } from "../parts/useShare";
import { MissingPage } from "./MissingPage";

export function PaidPage({ id }: { id: string }) {
  const { payments } = useAccount();
  const entry = useHistory().find((one) => one.id === id && !one.isReceived);
  const sale = useTrades().trades.find((trade) => trade.hash === id);
  const follow = useFollows().find((one) => one.hash === id);
  const share = useShare();
  const isNext = useGuide()?.at === 2 && follow !== undefined;
  if (!entry) return <MissingPage text="This payment isn't in this browser." />;
  const person = format.readPerson(entry.person)!;
  const view = payments[id];
  const first = person.kind === "email" ? person.name.split(" ")[0] : person.name;
  const amount = format.dollars(BigInt(entry.amount));
  return (
    <Done
      amount={amount}
      title={`${view?.isWaiting ? "Sent" : "Paid"} to ${person.name}`}
      transaction={entry.events[0]}
      slip={
        <>
          {view?.isWaiting && (
            <Line
              icon={<span className="avatar plain">{person.kind === "email" ? <EnvelopeSimple /> : <XLogo />}</span>}
              title={`Waiting for ${first} to collect`}
              detail={`Yours again after ${format.date(view.terms.expires)}`}
            />
          )}
          {entry.keptXlm && (
            <a href={`#/payment/${id}`}>
              <Line
                icon={<Coin of="xlm" size={44} />}
                title={`${format.xlm(BigInt(entry.keptXlm))} set aside`}
                detail={view?.loan ? `Still yours. You owe Blend ${format.dollars(view.loan.owed)}` : "Behind what you borrowed for this"}
                end={<CaretRight />}
              />
            </a>
          )}
          {!entry.keptXlm && !view?.isWaiting && (
            <Line
              icon={<Coin of="dollars" size={44} />}
              title={person.name === "Practice shop" ? "The shop has its dollars" : "The dollars have arrived"}
              detail={sale ? "Paid with XLM that you sold" : follow ? "Paid out of your trade" : "Paid from your dollars"}
            />
          )}
          {follow && (
            <a href={`#/position/${follow.number}`}>
              <Line
                icon={<MarketIcon symbol={follow.market} />}
                title={sideOf(follow.market, follow.isUp)}
                detail={
                  <>
                    {format.dollars(BigInt(follow.dollars))} of what you put in, <Gain value={profitOf(follow)!} />
                  </>
                }
                end={<CaretRight />}
              />
            </a>
          )}
          {sale && (
            <a href="#/trade/XLM">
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
      {follow && <NextStep after={2}>{null}</NextStep>}
      <a className={view?.isWaiting || isNext ? "button bare" : "button light"} href="#/">
        Done
      </a>
    </Done>
  );
}

export const collectLink = (id: string) => `${location.href.split("#")[0]}#/collect/${id}`;
