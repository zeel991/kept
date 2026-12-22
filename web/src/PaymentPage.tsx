import { useCallback, useEffect, useState } from "react";
import { topUp, useAccount } from "./account";
import { close, readPayment, setLimits, setPrice, settle, takeBack, withRoom, type Loan, type PaymentView } from "./lib/chain";
import { explain } from "./lib/explain";
import * as format from "./lib/format";
import { addEvent, useHistory } from "./lib/history";
import { newHelper } from "./lib/practice";
import { Outcomes } from "./PayPage";
import { PriceScale } from "./PriceScale";
import { useTask } from "./useTask";

export function PaymentPage({ id }: { id: string }) {
  const account = useAccount();
  const entry = useHistory().find((one) => one.id === id);
  const [view, setView] = useState<PaymentView | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(() => readPayment(id).then(setView, (error) => setProblem(explain(error))), [id]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  if (!view) {
    return (
      <main className="alone">
        <h1>{problem ? "This payment didn't load." : "Loading the payment"}</h1>
        {problem && <p>{problem}</p>}
      </main>
    );
  }
  const { terms, loan, isWaiting } = view;
  const refresh = async () => void (await Promise.all([load(), account.refresh()]));
  const isMine = terms.payer === account.key.publicKey();
  return (
    <main className="split">
      <div className="side">
        <a className="back" href="#/payments">
          All payments
        </a>
        <h1 className="money">
          {format.dollars(terms.amount)}
          <span>to {entry?.to ?? describe(terms.recipient)}</span>
        </h1>
        <Delivery view={view} isMine={isMine} refresh={refresh} />
        {entry && (
          <ol className="events">
            {entry.events.map(({ what, hash, time }) => (
              <li key={hash}>
                <span>{what}</span>
                <a href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
                  {format.day(time)}
                </a>
              </li>
            ))}
          </ol>
        )}
      </div>
      <section className="ground">
        <div className="inner">
          {loan ? (
            <LoanPanel id={id} loan={loan} isWaiting={isWaiting} isMine={isMine} refresh={refresh} />
          ) : (
            <>
              <h2>Nothing is owed</h2>
              <p>{entry?.events.some(({ what }) => what.includes("XLM")) ? "The loan is paid off, and the rest of the XLM is back in your account." : "This payment has no loan behind it."}</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

const describe = (recipient: PaymentView["terms"]["recipient"]) =>
  recipient.tag === "Address" ? format.short(recipient.values[0]) : recipient.tag === "Email" ? "an email address" : "an X handle";

/** Whether the dollars have arrived, and what the payer can do about it. */
function Delivery({ view, isMine, refresh }: { view: PaymentView; isMine: boolean; refresh: () => Promise<void> }) {
  const { key } = useAccount();
  const task = useTask();
  const [isCopied, setIsCopied] = useState(false);
  const { id, terms, isWaiting, loan } = view;
  const link = `${location.href.split("#")[0]}#/collect/${id}`;
  if (terms.recipient.tag === "Address") return <p>They got the dollars at once.</p>;
  if (!isWaiting) return <p>These dollars have been collected or taken back.</p>;
  const isExpired = Number(terms.expires) * 1000 < Date.now();
  const back = () =>
    task.run("Taking the dollars back", async (say) => {
      const missing = loan && loan.owed > terms.amount ? loan.owed - terms.amount : 0n;
      let helper = key;
      if (missing > 0n) {
        say("Finding someone to cover the interest");
        helper = await newHelper(withRoom(missing));
        say("Taking the dollars back");
      }
      const { hash } = await takeBack(id, helper, missing);
      addEvent(id, loan ? "Taken back, and the XLM returned" : "Taken back", hash);
      await refresh();
    });
  return (
    <>
      <p>
        {isExpired
          ? "Nobody has collected it. You can take it back, or keep waiting."
          : `It waits for them until ${format.day(terms.expires)}. Send them this link, which shows how to collect it.`}
      </p>
      <div className="actions">
        <button className="button" onClick={() => navigator.clipboard.writeText(link).then(() => setIsCopied(true))}>
          {isCopied ? "Copied" : "Copy their link"}
        </button>
        <a className="link" href={`#/collect/${id}`}>
          Open it here
        </a>
        {isExpired && isMine && (
          <button className="link" disabled={task.isBusy} onClick={back}>
            Take it back
          </button>
        )}
      </div>
      <p className="report" role="status">{task.step && `${task.step}…`}</p>
      {task.problem && <p className="problem" role="alert">{task.problem}</p>}
    </>
  );
}

function LoanPanel({ id, loan, isWaiting, isMine, refresh }: {
  id: string;
  loan: Loan;
  isWaiting: boolean;
  isMine: boolean;
  refresh: () => Promise<void>;
}) {
  const account = useAccount();
  const { key, price, realPrice } = account;
  const percent = (value: bigint) => Math.round(Number((value * 1000n) / realPrice) / 10);
  const saved = { low: percent(loan.limits.low), high: percent(loan.limits.high) };
  const task = useTask();
  const [draft, setDraft] = useState<typeof saved | null>(null);
  const [practice, setPractice] = useState<number | null>(null);
  const limits = draft ?? saved;
  const at = (value: number) => (realPrice * BigInt(value)) / 100n;

  const move = (now: number, isDone: boolean) => {
    setPractice(now);
    if (!isDone || now === percent(price)) return;
    task.run("Moving your practice price", async (say) => {
      await setPrice(key, now);
      await account.refresh();
      if (at(now) <= loan.limits.low || at(now) >= loan.limits.high) {
        say(`XLM reached ${format.price(at(now))}. Finding someone with dollars to pay off the loan`);
        const helper = await newHelper(withRoom(loan.owed));
        say("Selling just enough XLM");
        const { hash } = await settle(id, helper, loan.owed);
        addEvent(id, `Loan paid off with XLM at ${format.price(at(now))}`, hash);
        await setPrice(key, 100);
        await refresh();
      }
      setPractice(null);
    });
  };
  const payOff = () =>
    task.run("Paying off the loan", async (say) => {
      const owed = withRoom(loan.owed);
      if (account.balances.dollars < owed) say("Getting test dollars");
      await topUp(account, owed);
      say("Paying off the loan");
      const { hash } = await close(id, key, loan.owed);
      addEvent(id, "Loan paid off, and all the XLM returned", hash);
      await refresh();
    });
  const saveLimits = () =>
    task.run("Saving the prices", async () => {
      const { hash } = await setLimits(id, key, { low: at(limits.low), high: at(limits.high) });
      addEvent(id, "Selling prices changed", hash);
      await refresh();
      setDraft(null);
    });

  return (
    <>
      <h2>
        You owe {format.dollars(loan.owed)}, with {format.xlm(loan.xlm)} set aside
      </h2>
      <p>
        {isWaiting ? "The dollars are already set apart for them, whatever XLM does. " : ""}
        {isMine && "Drag the black mark to try another price. Only your payments see it."}
      </p>
      <PriceScale
        marks={{ ...limits, now: practice ?? percent(price) }}
        realPrice={realPrice}
        onLimits={isMine && !task.isBusy ? setDraft : undefined}
        onNow={isMine && !task.isBusy && !draft ? move : undefined}
      />
      <Outcomes amount={loan.owed} kept={loan.xlm} low={draft ? at(limits.low) : loan.limits.low} high={draft ? at(limits.high) : loan.limits.high} />
      {isMine && (
        <div className="actions">
          {draft ? (
            <>
              <button className="button" disabled={task.isBusy} onClick={saveLimits}>
                Save these prices
              </button>
              <button className="link" disabled={task.isBusy} onClick={() => setDraft(null)}>
                Undo
              </button>
            </>
          ) : (
            <button className="button quiet" disabled={task.isBusy} onClick={payOff}>
              Pay off {format.dollars(loan.owed)} and keep all the XLM
            </button>
          )}
        </div>
      )}
      <p className="report" role="status">{task.step && `${task.step}…`}</p>
      {task.problem && <p className="problem" role="alert">{task.problem}</p>}
    </>
  );
}
