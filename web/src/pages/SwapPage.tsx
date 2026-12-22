import { useState } from "react";
import { topUp, useAccount, usePosition } from "../account";
import { buyXlm, MOST_SWAP, ONE, sellXlm } from "../lib/chain";
import * as format from "../lib/format";
import { withFullMarket } from "../lib/practice";
import { dollarsFor, SPARE, xlmFor, xlmToGet } from "../lib/terms";
import { profitOn, rememberBuy, rememberSale } from "../lib/trades";
import { Coin, Line, Problem, TopBar } from "../parts/bits";
import { Keypad, Sum } from "../parts/Keypad";
import { Slide } from "../parts/Slide";
import { Gain } from "../parts/TradeLine";
import { useTask } from "../parts/useTask";

const GIFT = 500n * ONE;

/** Buys XLM for dollars, or sells it for them. The amount is always in dollars. */
export function SwapPage({ isBuy }: { isBuy: boolean }) {
  const account = useAccount();
  const { key, balances, price, refresh } = account;
  const { held, cost } = usePosition();
  const [text, setText] = useState("");
  const task = useTask(true);

  const amount = format.readDollars(text);
  const xlm = amount && (isBuy ? xlmFor(amount, price) : xlmToGet(amount, price));
  const free = isBuy ? balances.dollars : dollarsFor(balances.xlm > SPARE ? balances.xlm - SPARE : 0n, price);
  const most = free < MOST_SWAP ? free : MOST_SWAP;
  const isTooMuch = amount !== null && amount > most;

  const getDollars = () =>
    task.run("Getting test dollars", async () => {
      await topUp(account, balances.dollars + GIFT);
      await refresh();
    });
  const swap = () =>
    task.run(isBuy ? "Buying" : "Selling", async () => {
      try {
        const { hash, result } = await withFullMarket(() =>
          isBuy ? buyXlm(key, amount!, xlm!) : sellXlm(key, xlm!, amount!),
        );
        if (isBuy) rememberBuy(held, result, amount!, hash);
        else rememberSale(xlm!, result, hash);
        location.hash = `#/traded/${hash}`;
      } finally {
        await refresh().catch(() => {}); // If the price has moved, this shows the new one.
      }
    });

  return (
    <div className="paying swap">
      <TopBar
        back="#/trade"
        title={
          <Line
            icon={<Coin of="xlm" size={36} />}
            title={isBuy ? "Buy XLM" : "Sell XLM"}
            detail={`At ${format.rate(price)}`}
          />
        }
      />
      <main>
        <Sum text={text} />
        <p className="gets">
          {isTooMuch
            ? amount > MOST_SWAP
              ? `One trade can be up to ${format.dollars(MOST_SWAP)}`
              : `You have ${format.dollars(free)}${isBuy ? "" : " of XLM to sell"}`
            : xlm
              ? `${isBuy ? "You get" : "You sell"} ${format.xlm(xlm)}`
              : "How much?"}
        </p>
        {isBuy && !balances.dollars ? (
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
              {[25n, 50n, 100n].map((share) => (
                <button key={share} disabled={!most} onClick={() => setText(inCents((most * share) / 100n))}>
                  {share === 100n ? "Max" : `${share}%`}
                </button>
              ))}
            </div>
          </div>
        )}
        <Keypad onChange={setText} />
        <dl>
          <dt>Market fee, 0.3%</dt>
          <dd>{amount ? format.dollars((amount * 3n) / 1000n) : "None yet"}</dd>
          {!isBuy && (
            <>
              <dt>Your profit on it</dt>
              <dd>{amount && xlm ? <Gain value={profitOn(xlm, amount, cost)} /> : "None yet"}</dd>
            </>
          )}
        </dl>
        <Problem text={task.problem} />
        <Slide
          label={isBuy ? "Slide to buy" : "Slide to sell"}
          busyLabel={task.step}
          isDisabled={!xlm || isTooMuch || task.isBusy}
          onDone={swap}
        />
      </main>
    </div>
  );
}

const inCents = (dollars: bigint) => (Number(dollars / (ONE / 100n)) / 100).toFixed(2).replace(/\.00$/, "");
