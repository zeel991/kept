import { MagnifyingGlass } from "@phosphor-icons/react";
import { useState } from "react";
import { useAccount, usePosition } from "../account";
import * as format from "../lib/format";
import { network } from "../lib/network";
import { MARKETS } from "../lib/trading";
import { Amount, Line } from "../parts/bits";
import { FollowedTrade } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { Spark } from "../parts/Spark";
import { Gain } from "../parts/TradeLine";

const FILTERS = ["All", "Coins", "Metals", "Currencies"] as const;
/** The only one that people own here. It trades on an exchange, and payments can keep it. */
const XLM = { symbol: "XLM", name: "XLM", group: "Coins" };

export function TradePage() {
  const { board, openTrades } = useAccount();
  const { held } = usePosition();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const words = text.trim().toLowerCase();
  const shown = [XLM, ...MARKETS].filter(
    ({ symbol, name, group }) =>
      board[symbol] && (filter === "All" || filter === group) && `${symbol} ${name}`.toLowerCase().includes(words),
  );
  return (
    <main className="page tab markets">
      <h1>Trade</h1>
      {MARKETS.length > 0 && (
        <>
          <label className="search">
            <MagnifyingGlass />
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Bitcoin, gold, euro"
              aria-label="Search the markets"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div className="filters">
            {FILTERS.map((name) => (
              <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      {openTrades.length > 0 && !words && filter === "All" && (
        <section>
          <h2>Your open trades</h2>
          <div className="panel">
            {openTrades.map((trade) => (
              <FollowedTrade key={trade.number} trade={trade} />
            ))}
          </div>
        </section>
      )}
      <section>
        {shown.map(({ symbol, name }) => {
          const { price, real, past } = board[symbol];
          return (
            <a key={symbol} href={`#/trade/${symbol}`}>
              <Line
                icon={<MarketIcon symbol={symbol} />}
                title={name}
                detail={symbol === "XLM" ? `You have ${format.xlm(held, 0)}` : symbol}
                end={
                  <>
                    <Spark points={past} />
                    <Amount
                      value={format.quote(price)}
                      detail={
                        price !== real ? (
                          <span className="practiced">practice</span>
                        ) : (
                          past.length > 0 && <Gain value={price - past[0]}>{format.percent(past[0], price)}</Gain>
                        )
                      }
                    />
                  </>
                }
              />
            </a>
          );
        })}
        {!shown.length && (
          <p className="quiet">
            {Object.keys(board).length
              ? "No market has that name."
              : "The price feeds didn't answer. They get another try in a moment."}
          </p>
        )}
      </section>
      <p className="small">
        You own the XLM that you buy, on {network.exchange}.
        {MARKETS.length > 0 &&
          " Everything else follows a price: you put test dollars in, and they grow or shrink with it. That market is our own. What you win comes out of a pool of test dollars that we filled."}
      </p>
    </main>
  );
}
