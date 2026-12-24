import { ArrowDownRight, ArrowUpRight } from "@phosphor-icons/react";
import { useState } from "react";
import { useAccount } from "../account";
import { profitOf, useFollows } from "../lib/follows";
import * as format from "../lib/format";
import type { Market } from "../lib/trading";
import { Line, TopBar } from "../parts/bits";
import { FollowedTrade, FollowLine } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { Practice, Practiced } from "../parts/Practice";
import { PriceChart } from "../parts/PriceChart";
import { useSmooth } from "../parts/useSmooth";
import { Gain } from "../parts/TradeLine";

export function MarketPage({ market }: { market: Market }) {
  const { board, openTrades } = useAccount();
  const [picked, setPicked] = useState<number | null>(null);
  const { symbol, name, fee } = market;
  const quote = board[symbol];
  const price = useSmooth(quote?.price ?? null);
  const open = openTrades.filter((trade) => trade.market === symbol);
  const done = useFollows().filter((follow) => follow.market === symbol && follow.what !== "opened");
  const taken = done.reduce((sum, follow) => sum + (profitOf(follow) ?? 0n), 0n);
  const title = <Line icon={<MarketIcon symbol={symbol} size={36} />} title={name} detail={`${symbol} in dollars`} />;
  if (!quote) {
    return (
      <>
        <TopBar back="#/trade" title={title} />
        <main className="page">
          <p className="quiet">Its price feed is quiet right now, so nobody can trade it until it is back.</p>
        </main>
      </>
    );
  }
  const { past } = quote;
  return (
    <>
      <TopBar back="#/trade" title={title} />
      <main className="page trade">
        <header className="ticker">
          <strong>{format.quote((picked !== null && past[picked]) || price)}</strong>
          <p>
            {picked !== null && picked < past.length ? (
              hoursAgo((past.length - picked) / 2)
            ) : (
              <>
                {past.length > 0 && (
                  <>
                    <Gain value={price - past[0]}>{format.percent(past[0], price)}</Gain> since yesterday
                  </>
                )}
              </>
            )}
          </p>
          <Practiced symbol={symbol} quote={quote} />
        </header>
        <PriceChart
          past={past}
          price={price}
          marks={open.slice(0, 2).map((trade) => ({ price: trade.price, label: "Started at", isCost: true }))}
          picked={picked}
          onPick={setPicked}
          name={name}
          show={format.quote}
        />
        {open.length > 0 && (
          <div className="panel">
            {open.map((trade) => (
              <FollowedTrade key={trade.number} trade={trade} />
            ))}
          </div>
        )}
        <div>
          <h2>Which way will it go?</h2>
          <div className="buttons">
            <a className="button quiet" href={`#/trade/${symbol}/down`}>
              <ArrowDownRight />
              Down
            </a>
            <a className="button" href={`#/trade/${symbol}/up`}>
              <ArrowUpRight />
              Up
            </a>
          </div>
        </div>
        {done.length > 0 && (
          <section>
            <header>
              <h2>Closed</h2>
              <span className="quiet">
                <Gain value={taken} /> in all
              </span>
            </header>
            {done.map((follow) => (
              <FollowLine key={follow.hash} follow={follow} />
            ))}
          </section>
        )}
        <div className="narrow-only">
          <Practice symbol={symbol} />
        </div>
        <p className="small">
          Here you follow the price. You don't own the real thing. Nothing is borrowed, so the most you can lose is what you
          put in, and the most you can win is as much again. Getting in costs {fee}%, and so does getting out. A trade can stay
          open for a week. After that it can be closed for you, and you get what it is worth. The prices come from Reflector
          every five minutes, and the contract reads them itself.
        </p>
      </main>
    </>
  );
}

export const hoursAgo = (hours: number) =>
  hours < 1 ? "Half an hour ago" : hours < 2 ? "An hour ago" : `${Math.floor(hours)} hours ago`;
