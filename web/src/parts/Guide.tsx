// The first minute with the app: a trade, a shop paid from it, and the rest of the trade still open.

import { CaretRight, Check, X } from "@phosphor-icons/react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { useFollows } from "../lib/follows";
import { stored } from "../lib/stored";
import { payLink, usePracticeShop } from "../pages/PayPage";
import { Problem } from "./bits";

const isOver = stored("pata.guide", false);
const end = () => isOver.change(() => true);

export function Guide() {
  const { openTrades } = useAccount();
  const follows = useFollows();
  const over = isOver.use();
  const shop = usePracticeShop();
  const paid = follows.find(({ what }) => what === "paid");
  const trade = openTrades.find(({ number }) => !paid || number === paid.number);
  // Whoever closes the trade halfway can start again.
  if (over || (paid && !trade)) return null;
  const at = paid ? 2 : trade ? 1 : 0;
  const steps = [
    { title: "Put $50 on gold going up", detail: "Real prices, free test dollars" },
    { title: "Pay a shop $20 out of that trade", detail: "Just enough of it closes, in one transaction" },
    { title: "See the rest of it still open", detail: "Move the price, and watch it follow" },
  ];
  const go = [
    () => (location.hash = "#/trade/XAU/up?amount=50"),
    () => shop.visit((address) => `${payLink(format.readPerson(address)!, `trade-${trade!.number}`)}&amount=20`),
    () => (end(), (location.hash = `#/position/${trade!.number}`)),
  ];
  return (
    <section className="guide">
      <header>
        <h2>Try it in a minute</h2>
        <button className="round" onClick={end} aria-label="Hide this">
          <X />
        </button>
      </header>
      <ol>
        {steps.map(({ title, detail }, index) => (
          <li key={title} aria-current={index === at ? "step" : undefined} className={index < at ? "past" : undefined}>
            <button disabled={index !== at || shop.isBusy} onClick={go[index]}>
              <i>{index < at ? <Check weight="bold" aria-label="Done" /> : index + 1}</i>
              <span>
                <b>{title}</b>
                <small>{index === at && shop.step ? `${shop.step}…` : detail}</small>
              </span>
              {index === at && <CaretRight />}
            </button>
          </li>
        ))}
      </ol>
      <Problem text={shop.problem} />
    </section>
  );
}
