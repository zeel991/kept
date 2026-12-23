import { useEffect, useState } from "react";
import { GIFT, topUp, useAccount } from "../account";
import { lendDollars, ONE, prepareTakingOut } from "../lib/chain";
import * as format from "../lib/format";
import { isPractice } from "../lib/network";
import { Amount, Coin, Line, Problem, TopBar } from "../parts/bits";
import { useTask } from "../parts/useTask";

const YEAR_MS = 365 * 86_400_000;
/** Blend reads any amount over the balance as all of it. */
const ALL = 2n ** 63n - 1n;

export function EarnPage() {
  const account = useAccount();
  const { key, balances, earning, lending, refresh } = account;
  const task = useTask();
  const [hash, setHash] = useState("");
  const shown = useGrowing(earning, lending.earns);
  const [whole, digits] = (Number(shown) / Number(ONE)).toFixed(6).split(".");

  const run = (step: string, send: () => Promise<{ hash: string }>) =>
    task.run(step, async () => {
      setHash((await send()).hash);
      await refresh();
    });
  const putIn = () => run("Sending them to Blend", () => lendDollars(key, balances.dollars));
  const takeOut = () => run("Taking them out", async () => (await prepareTakingOut(key, key.publicKey(), ALL)).send());
  const getDollars = () =>
    task.run("Getting test dollars", async () => {
      await topUp(account, GIFT);
      await refresh();
    });
  return (
    <>
      <TopBar back={goBack} title="Earn" />
      <main className="page">
        <div className="holding earning">
          <Coin of="dollars" size={46} />
          <h1>
            ${Number(whole).toLocaleString("en-US")}
            <span>.{digits}</span>
          </h1>
          <p>
            {earning ? "Earning" : "Dollars that wait can earn"} <b>{(lending.earns * 100).toFixed(1)}%</b> a year
          </p>
        </div>
        <div className="panel">
          <Line
            icon={null}
            title="In your account"
            detail="Not earning yet"
            end={<Amount value={format.dollars(balances.dollars)} />}
          />
        </div>
        <Problem text={task.problem} />
        <p className="status" role="status">
          {task.step && `${task.step}…`}
          {!task.step && hash && (
            <a className="link" href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
              Done. See it on Stellar
            </a>
          )}
        </p>
        <div className="buttons">
          {earning > 0n && (
            <button className="button quiet" disabled={task.isBusy} onClick={takeOut}>
              Take it all out
            </button>
          )}
          {balances.dollars > 0n && (
            <button className="button" disabled={task.isBusy} onClick={putIn}>
              Earn on {format.dollars(balances.dollars)}
            </button>
          )}
          {isPractice && !balances.dollars && !earning && (
            <button className="button" disabled={task.isBusy} onClick={getDollars}>
              Get $500 of test dollars first
            </button>
          )}
        </div>
        <section>
          <h2>How it works</h2>
          <p className="lead">
            Blend lends your dollars to people who keep XLM or other assets behind their loans, and they pay you interest.
            You can take the dollars out whenever some aren't lent out, or pay a shop straight from here.
          </p>
        </section>
        <p className="small">
          {isPractice
            ? "This is the test network's rate, set by who borrows there today. Real rates are far lower."
            : "The rate changes with how many people borrow."}{" "}
          If a loan goes bad, Blend's insurance fund pays first, and lenders after that.
        </p>
      </main>
    </>
  );
}

/** Three pages lead here. */
const goBack = () => (history.length > 1 ? history.back() : location.assign("#/"));

/** Counts up between two looks at the network. */
function useGrowing(amount: bigint, rate: number): bigint {
  const [now, setNow] = useState({ amount, since: Date.now(), time: Date.now() });
  useEffect(() => {
    const since = Date.now();
    const tick = () => setNow({ amount, since, time: Date.now() });
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [amount]);
  return now.amount + BigInt(Math.round((Number(now.amount) * rate * (now.time - now.since)) / YEAR_MS));
}
