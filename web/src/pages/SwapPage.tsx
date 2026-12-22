import { useState } from "react";
import { GIFT, topUp, useAccount, usePosition } from "../account";
import { atLeast, MOST_SWAP } from "../lib/chain";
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
    amount !== null && (isBuy ? amount > balances.dollars : quote !== null && quote.xlm + SPARE > balances.xlm);
  const problem =
    amount && amount > MOST_SWAP
      ? `One trade can be up to ${format.dollars(MOST_SWAP)}`
      : isTooMuch
        ? "More than you have"
        : refusal;

  const getDollars = () =>
    task.run("Getting test dollars", async () => {
      await topUp(account, balances.dollars + GIFT);
      await refresh();
    });
  const trade = (quote: Quote) =>
    task.run(isBuy ? "Buying" : "Selling", async () => {
      try {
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
        <p className="gets">
          {problem ||
            (quote
              ? `${isBuy ? "You get about" : "You sell"} ${format.xlm(quote.xlm)}`
              : amount
                ? "Asking for a price…"
                : "How much?")}
        </p>
        {isPractice && isBuy && !balances.dollars ? (
          <button className="source" disabled={task.isBusy} onClick={getDollars}>
            <Line
              icon={<Coin of="dollars" />}
              title="Get $500 of test dollars"
              detail="You have none yet. They are free here"
            />
          </button>
        ) : (
          <div className="source">
            <Line
              icon={<Coin of={isBuy ? "dollars" : "xlm"} />}
              title={isBuy ? format.dollars(balances.dollars) : format.xlm(balances.xlm)}
              detail={isBuy ? "Yours to buy with" : `Free to sell, worth ${format.worth(balances.xlm, price)}`}
            />
            <div className="shares">
              {[50, 100, 250].map((dollars) => (
                <button key={dollars} onClick={() => setText(`${dollars}`)}>
                  ${dollars}
                </button>
              ))}
            </div>
          </div>
        )}
        <Keypad onChange={setText} />
        <dl>
          <dt>{quote?.venue ?? network.exchange}</dt>
          <dd>{network.exchangeFee} fee, in the price</dd>
          <dt>Price</dt>
          <dd>{quote ? `${format.rate(quote.rate)}, ${format.gap(quote.gap)}` : "Not asked yet"}</dd>
          <dt>You get at least</dt>
          <dd>
            {quote ? (isBuy ? format.xlm(atLeast(quote.xlm)) : format.dollars(atLeast(quote.dollars))) : "Not asked yet"}
          </dd>
          {!isBuy && (
            <>
              <dt>Your profit on it</dt>
              <dd>{quote ? <Gain value={profitOn(quote.xlm, quote.dollars, cost)} /> : "None yet"}</dd>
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
