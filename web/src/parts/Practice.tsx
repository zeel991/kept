// Only for the test network: moves a price for this person alone.

import { useState } from "react";
import { useAccount } from "../account";
import { setPrice, settle, withRoom } from "../lib/chain";
import * as format from "../lib/format";
import { addEvent } from "../lib/history";
import { percentOf } from "../lib/market";
import { newHelper } from "../lib/practice";
import { xlmToSell } from "../lib/terms";
import { rememberSale } from "../lib/trades";
import { marketOf, movePrice, type Quote } from "../lib/trading";
import { Problem } from "./bits";
import { useTask } from "./useTask";

/** The slider for one market, or for XLM. */
export function Practice({ symbol = "XLM" }: { symbol?: string }) {
  return symbol === "XLM" ? <PracticeXlm /> : <PracticeMarket symbol={symbol} />;
}

/** Stands by a price that this person moved, so that nobody takes it for the real one. */
export const Practiced = ({ quote: { price, real } }: { quote: Quote }) =>
  price !== real && <p className="practiced">Your practice price. The real one is {format.quote(real)}</p>;

function PracticeMarket({ symbol }: { symbol: string }) {
  const { key, board, refresh } = useAccount();
  const quote = board[symbol];
  if (!quote) return null;
  return (
    <PriceSlider
      name={marketOf(symbol)!.name}
      about="See at once what a move would do to your trades. Only your account sees this price."
      price={quote.price}
      realPrice={quote.real}
      show={format.quote}
      onMove={async (percent) => {
        await movePrice(key, symbol, percent);
        await refresh();
      }}
    />
  );
}

function PracticeXlm() {
  const { key, price, realPrice, payments, refresh } = useAccount();
  const [result, setResult] = useState("");
  const move = async (percent: number, say: (step: string) => void) => {
    setResult("");
    await setPrice(key, percent);
    await refresh();
    const now = (realPrice * BigInt(percent)) / 100n;
    for (const { id, loan } of Object.values(payments)) {
      if (!loan || (now > loan.limits.low && now < loan.limits.high)) continue;
      say("That is one of your prices. Someone with dollars pays off what you owe");
      const helper = await newHelper(withRoom(loan.owed));
      const { hash } = await settle(id, helper, loan.owed);
      addEvent(id, "sold", hash);
      const sold = xlmToSell(loan.owed, now);
      const profit = rememberSale({ xlm: sold, dollars: loan.owed, hash, place: "Set price" });
      setResult(
        `${format.xlm(sold)} was sold, for a ${profit < 0n ? "loss" : "profit"} of ${format.dollars(profit < 0n ? -profit : profit)}. ` +
          `${format.xlm(loan.xlm - sold)} came back to you.`,
      );
      await refresh();
    }
  };
  return (
    <PriceSlider
      name="XLM"
      about="See your profit change, and what comes back if XLM passes a price that sells. Only your account sees this price."
      price={price}
      realPrice={realPrice}
      show={format.price}
      result={result}
      onMove={move}
    />
  );
}

function PriceSlider({
  name,
  about,
  price,
  realPrice,
  show,
  result = "",
  onMove,
}: {
  name: string;
  about: string;
  price: bigint;
  realPrice: bigint;
  show: (price: bigint) => string;
  result?: string;
  onMove: (percent: number, say: (step: string) => void) => Promise<void>;
}) {
  const task = useTask();
  const [dragged, setDragged] = useState<number | null>(null);
  const current = percentOf(price, realPrice);
  const percent = dragged ?? current;
  const at = (realPrice * BigInt(percent)) / 100n;

  const move = (to: number) => {
    if (to === current) return setDragged(null);
    task.run(`Moving ${name} to ${show((realPrice * BigInt(to)) / 100n)}`, async (say) => {
      setDragged(to);
      try {
        await onMove(to, say);
      } finally {
        setDragged(null);
      }
    });
  };
  return (
    <section className="practice" aria-label="Practice price">
      <h2>Try another price of {name}</h2>
      <p>{about}</p>
      <output>{show(at)}</output>
      <input
        type="range"
        min={40}
        max={300}
        value={percent}
        disabled={task.isBusy}
        aria-label={`Practice price of ${name}`}
        aria-valuetext={show(at)}
        onChange={(event) => setDragged(Number(event.target.value))}
        onPointerUp={() => move(percent)}
        onKeyUp={() => move(percent)}
      />
      <p className="status" role="status">
        {task.step ? `${task.step}…` : result}
        {!task.step && current !== 100 && (
          <button className="link" onClick={() => move(100)}>
            Back to the real price, {show(realPrice)}
          </button>
        )}
      </p>
      <Problem text={task.problem} />
    </section>
  );
}
