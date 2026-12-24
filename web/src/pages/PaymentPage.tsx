import { useEffect, useState } from "react";
import { topUp, useAccount, usePosition } from "../account";
import {
  askExchange,
  close,
  ONE,
  readBalances,
  sellToClose,
  setLimits,
  takeBack,
  withRoom,
  type Limits,
  type Loan,
} from "../lib/chain";
import * as format from "../lib/format";
import { collectNote } from "../parts/collectNote";
import { addEvent, EVENT_NAMES, stateOf, STATE_NAMES, useHistory } from "../lib/history";
import { isPractice, network } from "../lib/network";
import { newHelper } from "../lib/practice";
import { profitOn, rememberSale, useTrades, type Trade } from "../lib/trades";
import { Amount, Avatar, Coin, Line, Problem, TopBar } from "../parts/bits";
import { PriceChart, usePastDay } from "../parts/PriceChart";
import { PriceSliders } from "../parts/PriceRange";
import { Sheet } from "../parts/Sheet";
import { Gain } from "../parts/TradeLine";
import { useShare } from "../parts/useShare";
import { useTask } from "../parts/useTask";
import { MissingPage } from "./MissingPage";
import { collectLink } from "./PaidPage";

export function PaymentPage({ id }: { id: string }) {
  const account = useAccount();
  const { key, price, payments, refresh } = account;
  const entry = useHistory().find((one) => one.id === id && !one.isReceived);
  const view = payments[id];
  const { cost } = usePosition();
  const { trades } = useTrades();
  const past = usePastDay();
  const task = useTask();
  const share = useShare();
  const [isEditing, setIsEditing] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  if (!entry) return <MissingPage text="This payment isn't in this browser." />;

  const person = format.readPerson(entry.person)!;
  const loan = view?.loan;
  const isWaiting = view?.isWaiting ?? false;
  const isLate = isWaiting && Number(view.terms.expires) * 1000 < Date.now();

  const payOff = (loan: Loan) =>
    task.run("Paying it off", async (say) => {
      const owed = withRoom(loan.owed);
      if (account.balances.dollars < owed) say("Getting test dollars");
      await topUp(account, owed);
      say("Paying it off");
      const { hash } = await close(id, key, loan.owed);
      addEvent(id, "cleared", hash);
      await refresh();
    });
  const sellOff = (loan: Loan, xlm: bigint) =>
    task.run("Selling just enough XLM", async () => {
      const { hash } = await sellToClose(id, key, xlm);
      const { xlm: after } = await readBalances(key.publicKey());
      // In practice, the fees are paid for us. Elsewhere this has the network's fee in it.
      const sold = loan.xlm - (after - account.balances.xlm);
      addEvent(id, "sold", hash);
      rememberSale({ xlm: sold, dollars: loan.owed, hash, place: network.exchange });
      await refresh();
    });
  const back = () =>
    task.run("Taking it back", async (say) => {
      const missing = loan && loan.owed > view.terms.amount ? loan.owed - view.terms.amount : 0n;
      const needsHelper = isPractice && missing > 0n;
      if (needsHelper) say("Finding someone to cover the interest");
      const helper = needsHelper ? await newHelper(withRoom(missing)) : key;
      say("Taking it back");
      const { hash } = await takeBack(id, helper, missing);
      addEvent(id, "returned", hash);
      await refresh();
    });

  return (
    <>
      <TopBar title={loan ? undefined : "Payment"} />
      <main className="page payment">
        {loan && (
          <>
            <div className="holding">
              <Coin of="xlm" size={46} />
              <h1>{format.xlm(loan.xlm)}</h1>
              <p>{format.worth(loan.xlm, price)} today, and still yours</p>
            </div>
            <figure>
              <PriceChart
                past={past}
                price={price}
                marks={[
                  { price: loan.limits.high, label: "Sells at" },
                  { price: loan.limits.low, label: "Sells at" },
                ]}
              />
              <figcaption>
                XLM is at <b>{format.price(price)}</b>
                {past?.length && (
                  <>
                    , <Gain value={price - past[0]}>{format.percent(past[0], price)}</Gain> since yesterday
                  </>
                )}
              </figcaption>
            </figure>
          </>
        )}
        <div className="panel">
          <Line
            icon={<Avatar person={person} />}
            title={person.name}
            detail={entry.note || person.detail}
            end={<Amount value={format.dollars(BigInt(entry.amount))} detail={STATE_NAMES[stateOf(entry, view)]} />}
          />
          {loan && (
            <dl>
              <dt>To pay it off now</dt>
              <dd>{format.dollars(loan.owed)}</dd>
              <dt>Interest so far</dt>
              <dd>
                {loan.owed - BigInt(entry.amount) < 50_000n
                  ? "Under a cent"
                  : format.dollars(loan.owed - BigInt(entry.amount))}
              </dd>
              <dt>Profit on this XLM</dt>
              <dd>
                <Gain value={profitOn(loan.xlm, (loan.xlm * price) / ONE, cost)} />
              </dd>
              <dt>XLM you'd get back</dt>
              <dd>All {format.xlm(loan.xlm)}</dd>
            </dl>
          )}
          {isWaiting && (
            <dl>
              <dt>{isLate ? "Nobody collected it by" : "Waits until"}</dt>
              <dd>
                {format.date(view.terms.expires)}, {format.time(view.terms.expires)}
              </dd>
            </dl>
          )}
        </div>
        <Problem text={task.problem} />
        <p className="status" role="status">
          {task.step && `${task.step}…`}
        </p>
        <div className="buttons">
          {isWaiting && !isLate && (
            <button
              className="button quiet"
              onClick={() => {
                const note = collectNote(view.terms.amount, view.terms.expires);
                share.run(collectLink(id, entry.secret), note.title, note.text);
              }}
            >
              {share.done || "Share the link"}
            </button>
          )}
          {isLate && (
            <button className="button" disabled={task.isBusy} onClick={back}>
              Take it back
            </button>
          )}
          {loan && (
            <button className="button quiet" disabled={task.isBusy} onClick={() => setIsEditing(true)}>
              Change prices
            </button>
          )}
          {loan && !isLate && (
            <button className="button" disabled={task.isBusy} onClick={() => setIsPaying(true)}>
              Pay it off
            </button>
          )}
        </div>
        <section>
          <h2>What happened</h2>
          {[...entry.events].reverse().map(({ what, hash, time }) => (
            <a key={hash} href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
              <Line
                icon={null}
                title={EVENT_NAMES[what]}
                detail={
                  <>
                    {format.day(time)}, {format.time(time)}
                    {what === "sold" && <Sale trade={trades.find((trade) => trade.hash === hash)} />}
                  </>
                }
                end={<small>See it on Stellar</small>}
              />
            </a>
          ))}
        </section>
      </main>
      {isPaying && loan && (
        <PayOff
          loan={loan}
          onClose={() => setIsPaying(false)}
          onDollars={() => (setIsPaying(false), payOff(loan))}
          onSell={(xlm) => (setIsPaying(false), sellOff(loan, xlm))}
        />
      )}
      {isEditing && loan && <EditPrices id={id} loan={loan} onClose={() => setIsEditing(false)} />}
    </>
  );
}

/** What a price that was reached did to the position. */
const Sale = ({ trade }: { trade?: Trade }) =>
  trade && (
    <>
      . {format.xlm(BigInt(trade.xlm))} sold, <Gain value={BigInt(trade.profit!)} />
    </>
  );

/** The two ways to end a loan early. */
function PayOff({
  loan,
  onClose,
  onDollars,
  onSell,
}: {
  loan: Loan;
  onClose: () => void;
  onDollars: () => void;
  onSell: (xlm: bigint) => void;
}) {
  const { balances, price } = useAccount();
  const { cost } = usePosition();
  const quote = useSale(loan.owed);
  // The payment's contract refuses a sale that needs far more XLM than the live price says. Soroswap's
  // small test pool can drift that far, and then only dollars can pay it off.
  const isTooFar = !!quote && Number((loan.owed * ONE) / quote) < Number(price) * (1 - network.widestGap);
  return (
    <Sheet label="Pay it off" onClose={onClose}>
      <h2>Pay off {format.dollars(loan.owed)}</h2>
      <button className="option" disabled={!isPractice && balances.dollars < loan.owed} onClick={onDollars}>
        <Line
          icon={<Coin of="dollars" />}
          title="With dollars"
          detail={
            balances.dollars < loan.owed
              ? isPractice
                ? "The app gets you free test dollars. All the XLM comes back"
                : `You have ${format.dollars(balances.dollars)}`
              : "All the XLM comes back"
          }
        />
      </button>
      <button className="option" disabled={!quote || isTooFar} onClick={() => quote && !isTooFar && onSell(quote)}>
        <Line
          icon={<Coin of="xlm" />}
          title={quote ? `By selling ${format.xlm(quote)}` : "By selling just enough XLM"}
          detail={
            isTooFar ? (
              `${network.exchange}'s price is too far from the live one right now, so it would sell too much XLM. Pay with dollars, or try later`
            ) : quote ? (
              <>
                On {network.exchange}, <Gain value={profitOn(quote, loan.owed, cost)} />. {format.xlm(loan.xlm - quote)}{" "}
                comes back
              </>
            ) : quote === null ? (
              `Asking ${network.exchange} for a price…`
            ) : (
              `${network.exchange} can't fill this right now`
            )
          }
        />
      </button>
    </Sheet>
  );
}

/** What the exchange takes for `dollars`: `null` while it asks, 0 if it can't. */
function useSale(dollars: bigint): bigint | null {
  const [xlm, setXlm] = useState<bigint | null>(null);
  useEffect(() => {
    askExchange(false, dollars).then(setXlm, () => setXlm(0n));
  }, [dollars]);
  return xlm;
}

function EditPrices({ id, loan, onClose }: { id: string; loan: Loan; onClose: () => void }) {
  const { key, price, refresh } = useAccount();
  const task = useTask();
  const [limits, change] = useState<Limits>(loan.limits);
  const save = () =>
    task.run("Saving", async () => {
      const { hash } = await setLimits(id, key, limits);
      addEvent(id, "changed", hash);
      await refresh();
      onClose();
    });
  return (
    <Sheet label="Change prices" onClose={() => !task.isBusy && onClose()}>
      <h2>Sell just enough XLM</h2>
      <PriceSliders limits={limits} price={price} onChange={change} />
      <Problem text={task.problem} />
      <button className="button" disabled={task.isBusy} onClick={save}>
        {task.step ? `${task.step}…` : "Save these prices"}
      </button>
    </Sheet>
  );
}
