import { CaretRight, PaperPlaneTilt } from "@phosphor-icons/react";
import { useState } from "react";
import { hoursAgo } from "./MarketPage";
import { useAccount, usePosition } from "../account";
import { ONE } from "../lib/chain";
import * as format from "../lib/format";
import { isPractice, network } from "../lib/network";
import { profitOn, useTrades } from "../lib/trades";
import { Amount, Avatar, Coin, Line, TopBar } from "../parts/bits";
import { EarnLine } from "../parts/EarnLine";
import { Practice } from "../parts/Practice";
import { PriceChart, usePastDay } from "../parts/PriceChart";
import { PriceRange } from "../parts/PriceRange";
import { Gain, TradeLine } from "../parts/TradeLine";

export function XlmPage() {
  const { balances, price } = useAccount();
  const { held, kept, cost, fair, loans } = usePosition();
  const { trades } = useTrades();
  const past = usePastDay();
  const [picked, setPicked] = useState<number | null>(null);
  const shown = (picked !== null && past?.[picked]) || price;
  const profit = profitOn(held, (held * price) / ONE, cost);
  // Part of the profit was there from the start, or missing, because of the price that a trade got.
  const headStart = (held * (fair - cost)) / ONE;
  const booked = trades.reduce((sum, trade) => sum + BigInt(trade.profit ?? 0), 0n);
  return (
    <>
      <TopBar
        back="#/trade"
        title={<Line icon={<Coin of="xlm" size={36} />} title="XLM" detail={`You have ${format.xlm(held)}`} />}
      />
      <main className="page trade">
        <header className="ticker">
          <strong>{format.rate(shown)}</strong>
          <p>
            {picked !== null && picked < (past?.length ?? 0)
              ? hoursAgo((past!.length - picked) / 2)
              : past?.length && (
                  <>
                    <Gain value={price - past[0]}>{format.percent(past[0], price)}</Gain> since yesterday
                  </>
                )}
          </p>
        </header>
        <PriceChart
          past={past}
          price={price}
          marks={[{ price: cost, label: trades.length ? "You paid" : "You started at", isCost: true }]}
          picked={picked}
          onPick={setPicked}
        />
        <div className="panel position">
          <Line
            icon={null}
            title={format.worth(held, price)}
            detail={`Your ${format.xlm(held)}`}
            end={<Amount value={<Gain value={profit} />} detail={format.percent(cost, price)} />}
          />
          <dl>
            <dt>{trades.length ? "You paid, on average" : "Price when you started"}</dt>
            <dd>{format.rate(cost)}</dd>
            {(headStart > ONE / 200n || headStart < -ONE / 200n) && (
              <>
                <dt>From buying {headStart > 0n ? "under" : "over"} the live price</dt>
                <dd>
                  <Gain value={headStart} />
                </dd>
                <dt>From XLM moving since</dt>
                <dd>
                  <Gain value={profit - headStart} />
                </dd>
              </>
            )}
            {kept > 0n && (
              <>
                <dt>Free to sell</dt>
                <dd>{format.xlm(balances.xlm)}</dd>
                <dt>Behind your payments</dt>
                <dd>{format.xlm(kept)}</dd>
              </>
            )}
            {trades.length > 0 && (
              <>
                <dt>{booked < 0n ? "Loss" : "Profit"} already taken</dt>
                <dd>
                  <Gain value={booked} />
                </dd>
              </>
            )}
          </dl>
        </div>
        <div className="buttons">
          <a className="button quiet" href="#/trade/XLM/sell">
            Sell
          </a>
          <a className="button" href="#/trade/XLM/buy">
            Buy
          </a>
        </div>
        <div className="panel">
          <a href="#/pay">
            <Line
              icon={
                <span className="avatar plain">
                  <PaperPlaneTilt />
                </span>
              }
              title="Pay from this position"
              detail="Keep the XLM, or sell just enough of it"
              end={<CaretRight />}
            />
          </a>
          <EarnLine />
        </div>
        {loans.length > 0 && (
          <section>
            <h2>Behind your payments</h2>
            <p className="small">Yours all along. Just enough is sold if XLM gets to one of these prices.</p>
            {loans.map(({ entry, loan }) => {
              const person = format.readPerson(entry.person)!;
              return (
                <a className="panel" key={entry.id} href={`#/payment/${entry.id}`}>
                  <Line
                    icon={<Avatar person={person} />}
                    title={format.xlm(loan.xlm)}
                    detail={`For ${format.dollars(BigInt(entry.amount))} to ${person.name}`}
                    end={
                      <Amount
                        value={format.worth(loan.xlm, price)}
                        detail={<Gain value={profitOn(loan.xlm, (loan.xlm * price) / ONE, cost)} />}
                      />
                    }
                  />
                  <PriceRange limits={loan.limits} price={price} />
                </a>
              );
            })}
          </section>
        )}
        {trades.length > 0 && (
          <section>
            <h2>Your trades</h2>
            {trades.map((trade) => (
              <TradeLine key={trade.hash} trade={trade} />
            ))}
          </section>
        )}
        {isPractice && (
          <div className="narrow-only">
            <Practice />
          </div>
        )}
        <p className="small">
          Trades go to {network.exchange}, an exchange on {network.name}. Its price can differ from the live one above, which
          is Reflector's and follows many exchanges.
          {isPractice &&
            " When you try another price, or Soroswap can't fill a trade or is over 12% from the live price, our own practice market takes the other side."}
        </p>
      </main>
    </>
  );
}
