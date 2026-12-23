import { useState } from "react";
import { useAccount } from "../account";
import { rememberFollow, useFollows } from "../lib/follows";
import * as format from "../lib/format";
import { closeTrade, marketOf, type OpenTrade } from "../lib/trading";
import { Amount, Line, Problem, TopBar } from "../parts/bits";
import { FollowLine, sideOf, useWorth } from "../parts/FollowLine";
import { NextStep } from "../parts/Guide";
import { MarketIcon } from "../parts/MarketIcon";
import { Practice, Practiced } from "../parts/Practice";
import { PriceChart } from "../parts/PriceChart";
import { Sheet } from "../parts/Sheet";
import { Slide } from "../parts/Slide";
import { useSmooth } from "../parts/useSmooth";
import { Gain } from "../parts/TradeLine";
import { useTask } from "../parts/useTask";
import { MissingPage } from "./MissingPage";

const WEEK = 7n * 86_400n;

/** One open trade: what it is worth now, and the ways out of it. */
export function PositionPage({ number }: { number: number }) {
  const { openTrades, board } = useAccount();
  const [isClosing, setIsClosing] = useState(false);
  const trade = openTrades.find((one) => one.number === number);
  const past = useFollows().filter((follow) => follow.number === number);
  const worth = useWorth(trade);
  const shown = useSmooth(worth);
  const price = useSmooth(board[trade?.market ?? ""]?.price ?? null);
  if (!trade) {
    if (!past.length) return <MissingPage text="You have no trade with this number." />;
    // Right after it opened, the network may need a moment to show it.
    const isNew = past[0].what === "opened" && Date.now() / 1000 - past[0].time < 60;
    return isNew ? <MissingPage text="Fetching your trade…" /> : <Over number={number} />;
  }

  const { market: symbol, is_up: isUp, dollars, price: start, opened } = trade;
  const { name } = marketOf(symbol)!;
  const quote = board[symbol];
  return (
    <>
      <TopBar
        back="#/trade"
        title={
          <Line
            icon={<MarketIcon symbol={symbol} size={36} />}
            title={sideOf(symbol, isUp)}
            detail={`${format.dollars(dollars)} put in`}
          />
        }
      />
      <main className="page trade">
        {worth === null || shown === null ? (
          <p className="quiet">Its price feed is quiet right now. You can close this trade once it is back.</p>
        ) : (
          <>
            <header className="ticker">
              <strong>{format.dollars(shown)}</strong>
              <p>
                <Gain value={shown - dollars} />, <Gain value={shown - dollars}>{format.percent(dollars, shown)}</Gain> on
                what you put in
              </p>
              <Practiced symbol={symbol} quote={quote} />
            </header>
            <PriceChart
              past={quote.past}
              price={price}
              marks={[{ price: start, label: "Started at", isCost: true }]}
              name={name}
              show={format.quote}
            />
            <NextStep after={2}>{null}</NextStep>
          </>
        )}
        <div className="panel">
          <dl className="bare">
            <dt>{name} now</dt>
            <dd>{quote ? format.quote(quote.price) : "Not known"}</dd>
            <dt>Price you got in at</dt>
            <dd>{format.quote(start)}</dd>
            <dt>Opened</dt>
            <dd>
              {format.day(Number(opened))}, {format.time(opened)}
            </dd>
            <dt>Can stay open until</dt>
            <dd>{format.date(opened + WEEK)}</dd>
          </dl>
        </div>
        {worth !== null && (
          <div className="buttons">
            <button className="button quiet" onClick={() => setIsClosing(true)}>
              Close it
            </button>
            <a className="button" href={`#/pay?from=trade-${number}`}>
              Pay from it
            </a>
          </div>
        )}
        {past.some(({ what }) => what === "paid") && (
          <section>
            <h2>Paid from it</h2>
            {past
              .filter(({ what }) => what === "paid")
              .map((follow) => (
                <FollowLine key={follow.hash} follow={follow} />
              ))}
          </section>
        )}
        <div className="narrow-only">
          <Practice symbol={symbol} />
        </div>
      </main>
      {isClosing && worth !== null && <Closing trade={trade} worth={worth} onClose={() => setIsClosing(false)} />}
    </>
  );
}

function Closing({ trade, worth, onClose }: { trade: OpenTrade; worth: bigint; onClose: () => void }) {
  const { key, balances, refresh } = useAccount();
  const task = useTask("trading");
  const { market, is_up: isUp, dollars, number } = trade;
  const close = () =>
    task.run("Closing", async () => {
      try {
        const { hash, result } = await closeTrade(key, trade, worth);
        const brought = result.toString();
        rememberFollow({ what: "closed", market, isUp, dollars: dollars.toString(), brought, number, hash });
        location.hash = `#/traded/${hash}`;
      } finally {
        await refresh().catch(() => {});
      }
    });
  return (
    <Sheet label="Close this trade" onClose={() => !task.isBusy && onClose()}>
      <div className="review">
        <MarketIcon symbol={market} size={60} />
        <h2>{format.dollars(worth)}</h2>
        <b>back to you</b>
        <small>{sideOf(market, isUp)}</small>
      </div>
      <div className="panel">
        <Line
          icon={null}
          title={`${format.dollars(dollars)} put in`}
          detail={`You will have ${format.dollars(balances.dollars + worth)}`}
          end={<Amount value={<Gain value={worth - dollars} />} detail={worth < dollars ? "loss" : "profit"} />}
        />
      </div>
      <Problem text={task.problem} />
      <Slide label="Slide to close" busyLabel={task.step} isDisabled={task.isBusy} onDone={close} />
    </Sheet>
  );
}

function Over({ number }: { number: number }) {
  const past = useFollows().filter((follow) => follow.number === number);
  return (
    <>
      <TopBar back="#/trade" title="This trade is over" />
      <main className="page">
        <section>
          {past.map((follow) => (
            <FollowLine key={follow.hash} follow={follow} />
          ))}
        </section>
      </main>
    </>
  );
}
