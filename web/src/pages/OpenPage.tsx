import { useState } from "react";
import { GIFT, topUp, useAccount } from "../account";
import { ONE } from "../lib/chain";
import { rememberFollow } from "../lib/follows";
import * as format from "../lib/format";
import { withFullPool } from "../lib/practice";
import { mostIn, openTrade, withFee, worthOf, type Market } from "../lib/trading";
import { Coin, Line, Problem, TopBar } from "../parts/bits";
import { Keypad, Sum } from "../parts/Keypad";
import { MarketIcon } from "../parts/MarketIcon";
import { Slide } from "../parts/Slide";
import { useTask } from "../parts/useTask";
import { MissingPage } from "./MissingPage";

/** Puts dollars on a price that goes up, or down. */
export function OpenPage({ market, isUp, start }: { market: Market; isUp: boolean; start: string }) {
  const account = useAccount();
  const { key, balances, board, refresh } = account;
  const [text, setText] = useState(format.readDollars(start) ? start : "");
  const task = useTask("trading");
  const { symbol, name, most, fee } = market;
  const quote = board[symbol];
  if (!quote) return <MissingPage text={`The price feed for ${name} is quiet right now. Try again in a few minutes.`} />;

  const amount = format.readDollars(text);
  const problem = !amount
    ? ""
    : amount > mostIn(market)
      ? `One trade here can be up to ${format.dollars(mostIn(market))}`
      : amount < ONE
        ? "A trade starts at $1.00"
        : "";
  /** In practice, dollars are free. Whoever is short of them gets the rest on the way. */
  const isShort = (amount ?? ONE) > balances.dollars;
  /** What this trade would be worth if the price moved by that much. */
  const example = amount && !problem ? amount : 50n * ONE;
  const worthAt = (percent: bigint) => {
    const trade = { number: 0, market: symbol, is_up: isUp, dollars: example, price: withFee(quote.price, market, isUp) };
    return `${format.dollars(example)} becomes ${format.dollars(worthOf({ ...trade, opened: 0n }, (quote.price * (100n + percent)) / 100n))}`;
  };

  const open = (dollars: bigint) =>
    task.run(isShort ? "Getting test dollars" : "Opening", async (say) => {
      try {
        await topUp(account, dollars > balances.dollars ? balances.dollars + GIFT : dollars);
        say("Opening");
        const { hash, result } = await withFullPool(() => openTrade(key, market, isUp, dollars, quote.price));
        rememberFollow({
          what: "opened",
          market: symbol,
          isUp,
          dollars: dollars.toString(),
          brought: null,
          number: result.number,
          hash,
        });
        location.hash = `#/traded/${hash}`;
      } finally {
        await refresh().catch(() => {});
      }
    });

  const shares = [25, 50, 100].filter((dollars) => dollars <= most);
  return (
    <div className="paying swap">
      <TopBar
        back={`#/trade/${symbol}`}
        title={
          <Line
            icon={<MarketIcon symbol={symbol} size={36} />}
            title={`${name} goes ${isUp ? "up" : "down"}`}
            detail={`${format.quote(quote.price)} now`}
          />
        }
      />
      <main>
        <Sum text={text} />
        <p className={problem ? "gets wrong" : "gets"}>
          {problem || (amount ? "You can lose all of it, or make as much again" : "How much do you put in?")}
        </p>
        <div className="source">
          <Line
            icon={<Coin of="dollars" />}
            title={format.dollars(balances.dollars)}
            detail={isShort ? "You get $500 of test dollars as you slide" : "Yours to trade with"}
          />
          <div className="shares">
            {shares.map((dollars) => (
              <button key={dollars} onClick={() => setText(`${dollars}`)}>
                ${dollars}
              </button>
            ))}
          </div>
        </div>
        <Keypad onChange={setText} />
        <dl>
          <dt>If it goes up 10%</dt>
          <dd>{worthAt(10n)}</dd>
          <dt>If it goes down 10%</dt>
          <dd>{worthAt(-10n)}</dd>
          <dt>Fee</dt>
          <dd>
            {fee}% in, {fee}% out
          </dd>
          <dt>Can stay open</dt>
          <dd>A week</dd>
        </dl>
        <Problem text={task.problem} />
        <Slide
          label="Slide to open"
          busyLabel={task.step}
          isDisabled={!amount || problem !== "" || task.isBusy}
          onDone={() => amount && open(amount)}
        />
      </main>
    </div>
  );
}
