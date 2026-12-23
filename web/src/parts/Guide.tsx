// The first minute with the app: a trade, a shop paid from it, and the rest of the trade still open.

import { CaretRight, Check, X } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { useFollows } from "../lib/follows";
import { stored } from "../lib/stored";
import { MARKETS } from "../lib/trading";
import { payLink, usePracticeShop } from "../pages/PayPage";
import { Problem } from "./bits";

const isOver = stored("pata.guide", false);
const end = () => isOver.change(() => true);

const STEPS = [
  { title: "Put $50 on gold going up", detail: "Real prices, free test dollars" },
  { title: "Pay a shop $20 out of that trade", detail: "Just enough of it closes, in one transaction" },
  { title: "See the rest of it still open", detail: "Move the price, and watch it follow" },
];

/** The step that someone is at, and how to take it. Nothing once they are through, or have hidden the guide. */
export function useGuide() {
  const { openTrades } = useAccount();
  const follows = useFollows();
  const over = isOver.use();
  const shop = usePracticeShop();
  const paid = follows.find(({ what }) => what === "paid");
  // The account learns of a new trade a moment after this browser.
  const number = paid?.number ?? openTrades[0]?.number ?? follows.find(({ what }) => what === "opened")?.number;
  const wasClosed = follows.some((one) => one.what === "closed" && one.number === number);
  if (over || !MARKETS.length || (paid && wasClosed)) return null;
  const at = paid ? 2 : number !== undefined && !wasClosed ? 1 : 0;
  const go = [
    () => (location.hash = "#/trade/XAU/up?amount=50"),
    () => shop.visit((address) => `${payLink(format.readPerson(address)!, `trade-${number}`)}&amount=20`),
    () => (end(), (location.hash = `#/position/${number}`)),
  ][at];
  return { at, go, shop };
}

export function Guide() {
  const guide = useGuide();
  if (!guide) return null;
  const { at, go, shop } = guide;
  return (
    <section className="guide">
      <header>
        <h2>Try it in a minute</h2>
        <button className="round" onClick={end} aria-label="Hide this">
          <X />
        </button>
      </header>
      <ol>
        {STEPS.map(({ title, detail }, index) => (
          <li key={title} aria-current={index === at ? "step" : undefined} className={index < at ? "past" : undefined}>
            <button disabled={index !== at || shop.isBusy} onClick={go}>
              <i>{index < at ? <Check weight="bold" aria-label="Done" /> : index + 1}</i>
              <span>
                <b>{title}</b>
                {index >= at && <small>{index === at && shop.step ? `${shop.step}…` : detail}</small>}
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

/** Goes on from a receipt with the next step, or gives what the receipt offers to everyone else. */
export function NextStep({ after, children }: { after: number; children: ReactNode }) {
  const guide = useGuide();
  if (guide?.at !== after) return children;
  const { go, shop } = guide;
  return (
    <button className="button light" disabled={shop.isBusy} onClick={go}>
      {shop.step ? `${shop.step}…` : `Next: ${["", "pay a shop $20 from it", "see the rest still open"][after]}`}
    </button>
  );
}
