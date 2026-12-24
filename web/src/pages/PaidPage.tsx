import { CaretRight, EnvelopeSimple, XLogo } from "@phosphor-icons/react";
import { useAccount } from "../account";
import { profitOf, useFollows } from "../lib/follows";
import * as format from "../lib/format";
import { collectNote } from "../parts/collectNote";
import { CHAINS } from "../lib/crossing";
import { CrossedLine } from "../parts/CrossedLine";
import { useHistory } from "../lib/history";
import { useTrades } from "../lib/trades";
import { Coin, Line } from "../parts/bits";
import { sideOf, useWorth } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { Done } from "../parts/Done";
import { NextStep, useGuide } from "../parts/Guide";
import { Gain } from "../parts/TradeLine";
import { useShare } from "../parts/useShare";
import { MissingPage } from "./MissingPage";

export function PaidPage({ id }: { id: string }) {
  const { payments, openTrades } = useAccount();
  const entry = useHistory().find((one) => one.id === id && !one.isReceived);
  const sale = useTrades().trades.find((trade) => trade.hash === id);
  const follow = useFollows().find((one) => one.hash === id);
  const share = useShare();
  const rest = useWorth(openTrades.find((one) => one.number === follow?.number));
  const isNext = useGuide()?.at === 3 && follow !== undefined;
  if (!entry) return <MissingPage text="This payment isn't in this browser." />;
  const person = format.readPerson(entry.person)!;
  const view = payments[id];
  const first = person.kind === "email" ? person.name.split(" ")[0] : person.name;
  const amount = format.dollars(BigInt(entry.amount));
  return (
    <Done
      amount={amount}
      title={
        entry.chain
          ? `Sent to ${person.name} on ${CHAINS[entry.chain]?.name ?? "another chain"}`
          : `${view?.isWaiting ? "Ready for" : "Paid to"} ${person.name}`
      }
      transaction={entry.events[0]}
      slip={
        <>
          {view?.isWaiting && (
            <Line
              icon={<span className="avatar plain">{person.kind === "email" ? <EnvelopeSimple /> : <XLogo />}</span>}
              title={`Now send ${first} the link`}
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
          {entry.chain && <CrossedLine hash={entry.events[0].hash} chainKey={entry.chain} to={person.value} />}
          {!entry.keptXlm && !view?.isWaiting && !entry.chain && (
            <Line
              icon={<Coin of="dollars" size={44} />}
              title={person.name === "Practice shop" ? "The shop has its dollars" : "The dollars have arrived"}
              detail={sale ? "Paid with XLM that you sold" : follow ? "Paid out of your trade, in one transaction" : "Paid from your dollars"}
            />
          )}
          {follow && (
            <a href={`#/position/${follow.number}`}>
              <Line
                icon={<MarketIcon symbol={follow.market} />}
                title={rest === null ? sideOf(follow.market, follow.isUp) : `${format.dollars(rest)} still open`}
                detail={
                  <>
                    {rest !== null && `${sideOf(follow.market, follow.isUp)}${profitOf(follow) === null ? "" : ". "}`}
                    {profitOf(follow) !== null && (
                      <>
                        <Gain value={profitOf(follow)!} /> {profitOf(follow)! < 0n ? "loss" : "profit"} taken
                      </>
                    )}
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
        <button className="button light" onClick={() => {
            const note = collectNote(view.terms.amount, view.terms.expires);
            share.run(collectLink(id, entry.secret), note.title, note.text);
          }}>
          {share.done || `Share the link with ${first}`}
        </button>
      )}
      {follow && <NextStep after={3}>{null}</NextStep>}
      <a className={view?.isWaiting || isNext ? "button bare" : "button light"} href="#/">
        Done
      </a>
    </Done>
  );
}

export const collectLink = (id: string, secret = "") =>
  `${location.href.split("#")[0]}#/collect/${id}${secret && `/${secret}`}`;
