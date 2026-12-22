// Only for the test network: moves the price of XLM for this person's own payments.

import { useState } from "react";
import { useAccount } from "../account";
import { setPrice, settle, withRoom } from "../lib/chain";
import * as format from "../lib/format";
import { addEvent } from "../lib/history";
import { percentOf } from "../lib/market";
import { newHelper } from "../lib/practice";
import { xlmToSell } from "../lib/terms";
import { rememberSale } from "../lib/trades";
import { Problem } from "./bits";
import { useTask } from "./useTask";

export function Practice() {
  const { key, price, realPrice, payments, refresh } = useAccount();
  const task = useTask();
  const [dragged, setDragged] = useState<number | null>(null);
  const [result, setResult] = useState("");
  const current = percentOf(price, realPrice);
  const percent = dragged ?? current;
  const at = (realPrice * BigInt(percent)) / 100n;

  const move = (to: number) => {
    if (to === current) return setDragged(null);
    setResult("");
    task.run(`Moving XLM to ${format.price((realPrice * BigInt(to)) / 100n)}`, async (say) => {
      await setPrice(key, to);
      await refresh();
      setDragged(null);
      const now = (realPrice * BigInt(to)) / 100n;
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
    });
  };

  return (
    <section className="practice" aria-label="Practice price">
      <h2>Try another price</h2>
      <p>See your profit change, and what comes back if XLM passes a price that sells. Only your account sees this price.</p>
      <output>{format.price(at)}</output>
      <input
        type="range"
        min={40}
        max={300}
        value={percent}
        disabled={task.isBusy}
        aria-label="Practice price of XLM"
        aria-valuetext={format.price(at)}
        onChange={(event) => setDragged(Number(event.target.value))}
        onPointerUp={() => move(percent)}
        onKeyUp={() => move(percent)}
      />
      <p className="status" role="status">
        {task.step ? `${task.step}…` : result}
        {!task.step && current !== 100 && (
          <button className="link" onClick={() => move(100)}>
            Back to the real price, {format.price(realPrice)}
          </button>
        )}
      </p>
      <Problem text={task.problem} />
    </section>
  );
}
