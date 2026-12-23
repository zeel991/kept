import { useState } from "react";
import { topUp, useAccount, usePosition, withGift } from "../account";
import { atLeast, MOST_SWAP, ONE } from "../lib/chain";
import * as format from "../lib/format";
import { swap, type Quote } from "../lib/market";
import { isPractice, network } from "../lib/network";
import { SPARE } from "../lib/terms";
import { profitOn, rememberBuy, rememberSale } from "../lib/trades";
import { Coin, Line, Problem, TopBar } from "../parts/bits";
import { Keypad, Sum } from "../parts/Keypad";
import { Slide } from "../parts/Slide";
import { Gain } from "../parts/TradeLine";
import { useQuote } from "../parts/useQuote";
import { useTask } from "../parts/useTask";

/** Buys XLM for dollars, or sells it for them. People type dollars both ways. */
export function SwapPage({ isBuy }: { isBuy: boolean }) {
  const account = useAccount();
  const { key, balances, price, refresh } = account;
  const { held, cost } = usePosition();
  const [text, setText] = useState("");
  const [attempt, setAttempt] = useState(0);
  const task = useTask("market");

  const amount = format.readDollars(text);
  const { quote, refusal } = useQuote(isBuy, amount, attempt);
  const isTooMuch =
    amount !== null && (isBuy ? !isPractice && amount > balances.dollars : quote !== null && quote.xlm + SPARE > balances.xlm);
  const problem =
    amount && amount > MOST_SWAP
      ? `One trade can be up to ${format.dollars(MOST_SWAP)}`
      : isTooMuch
        ? "More than you have"
        : refusal;

  /** In practice, dollars are free. Whoever is short of them gets the rest on the way. */
  const isShort = isPractice && isBuy && (amount ?? ONE) > balances.dollars;
  const trade = (quote: Quote) =>
    task.run(isShort ? "Getting test dollars" : isBuy ? "Buying" : "Selling", async (say) => {
      try {
        if (isShort) await topUp(account, withGift(amount!, balances.dollars));
        say(isBuy ? "Buying" : "Selling");
        const done = { ...(await swap(key, quote)), place: quote.venue };
        if (isBuy) rememberBuy(held, price, done);
        else rememberSale(done);
        location.hash = `#/traded/${done.hash}`;
      } finally {
        await refresh().catch(() => {});
        setAttempt((old) => old + 1); // If the price has moved, this asks for the new one.
      }
    });

  return (
    <div className="paying swap">
      <TopBar
        back="#/trade/XLM"
        title={
          <Line
            icon={<Coin of="xlm" size={36} />}
            title={isBuy ? "Buy XLM" : "Sell XLM"}
            detail={`${format.rate(price)} live`}
          />
        }
      />
      <main>
        <Sum text={text} />
        <p className={problem ? "gets wrong" : "gets"}>
          {problem ||
            (quote
              ? `${isBuy ? "You get about" : "You sell"} ${format.xlm(quote.xlm)}`
              : amount
                ? "Asking for a price…"
                : "How much?")}
        </p>
        <div className="source">
          <Line
            icon={<Coin of={isBuy ? "dollars" : "xlm"} />}
            title={isBuy ? format.dollars(balances.dollars) : format.xlm(balances.xlm)}
            detail={
              isShort
                ? "You get free test dollars as you slide"
                : isBuy
                  ? "Yours to buy with"
                  : `Free to sell, worth ${format.worth(balances.xlm, price)}`
            }
          />
          <div className="shares">
            {[50, 100, 250].map((dollars) => (
              <button key={dollars} onClick={() => setText(`${dollars}`)}>
                ${dollars}
              </button>
            ))}
          </div>
        </div>
        <Keypad onChange={setText} />
        <dl>
          <dt>{quote?.venue ?? network.exchange}</dt>
          <dd>{network.exchangeFee} fee included</dd>
          <dt>Price</dt>
          <dd>{quote ? `${format.rate(quote.rate)}, ${format.gap(quote.gap)}` : format.rate(price)}</dd>
          {quote && (
            <>
              <dt>You get at least</dt>
              <dd>{isBuy ? format.xlm(atLeast(quote.xlm)) : format.dollars(atLeast(quote.dollars))}</dd>
            </>
          )}
          {!isBuy && quote && (
            <>
              <dt>Your profit on it</dt>
              <dd>
                <Gain value={profitOn(quote.xlm, quote.dollars, cost)} />
              </dd>
            </>
          )}
        </dl>
        {quote?.reason && <p className="small">{quote.reason} This goes to our practice market.</p>}
        <Problem text={task.problem} />
        <Slide
          label={isBuy ? "Slide to buy" : "Slide to sell"}
          busyLabel={task.step}
          isDisabled={!quote || problem !== "" || task.isBusy}
          onDone={() => quote && trade(quote)}
        />
      </main>
    </div>
  );
}
