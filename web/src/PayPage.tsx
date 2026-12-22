import { useEffect, useState } from "react";
import { topUp, useAccount } from "./account";
import { pay, readLendingTerms, transferDollars, type LendingTerms, type Recipient } from "./lib/chain";
import { toEmail, toHandle } from "./lib/claim";
import * as format from "./lib/format";
import { remember } from "./lib/history";
import { newAccount } from "./lib/practice";
import { xlmToKeep, xlmToSell } from "./lib/terms";
import { PriceScale } from "./PriceScale";
import { useTask } from "./useTask";

const TIMES = { "10 minutes": 600, "1 day": 86_400, "7 days": 604_800, "30 days": 2_592_000 };

export function PayPage({ query }: { query: URLSearchParams }) {
  const account = useAccount();
  const task = useTask();
  const [to, setTo] = useState(query.get("to") ?? "");
  const [amountText, setAmountText] = useState(query.get("amount") ?? "40.00");
  const [isKeeping, setIsKeeping] = useState(true);
  const [limits, setLimits] = useState({ low: 75, high: 140 });
  const [time, setTime] = useState<keyof typeof TIMES>("7 days");
  const [lending, setLending] = useState<LendingTerms | null>(null);
  useEffect(() => void readLendingTerms().then(setLending, () => {}), []);

  const payee = format.readPayee(to);
  const amount = format.readDollars(amountText);
  const now = Number((account.price * 100n) / account.realPrice);
  const at = (percent: number) => (account.realPrice * BigInt(percent)) / 100n;
  const [low, high] = [at(limits.low), at(limits.high)];
  const kept = amount && lending ? xlmToKeep(amount, low, lending.lends) : null;
  const isTooMuch = isKeeping && kept !== null && kept > account.balances.xlm - 100_000_000n;
  const canPay = payee && amount && !isTooMuch && (!isKeeping || kept) && !task.isBusy;
  const waits = payee && payee.kind !== "address";

  const submit = () =>
    task.run("Preparing the payment", async (say) => {
      if (!payee || !amount) return;
      const entry = { to: payee.label, amount: amount.toString() };
      if (!isKeeping) {
        if (account.balances.dollars < amount) say("Getting test dollars");
        await topUp(account, amount);
      }
      if (!isKeeping && payee.kind === "address") {
        say(`Paying ${format.dollars(amount)}`);
        const { hash } = await transferDollars(account.key, payee.value, amount);
        remember({ ...entry, id: hash, isTransfer: true }, hash);
        location.hash = "#/payments";
      } else {
        if (waits) say(`Looking up how ${payee.kind === "email" ? payee.value.split("@")[1] : "X"} signs its email`);
        const recipient = await recipientFor(payee);
        say(`Paying ${format.dollars(amount)}`);
        const { result: id, hash } = await pay(account.key, {
          recipient,
          amount,
          keep: isKeeping ? { xlm: kept!, limits: { low, high } } : undefined,
          expires: BigInt(Math.floor(Date.now() / 1000) + TIMES[time]),
        });
        remember({ ...entry, id }, hash);
        location.hash = `#/payment/${id}`;
      }
      await account.refresh();
    });

  return (
    <main className="split">
      <form
        className="side"
        onSubmit={(event) => {
          event.preventDefault();
          if (canPay) submit();
        }}
      >
        <h1>Pay someone</h1>
        <label className="field">
          <span>To</span>
          <input
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder="name@gmail.com, @handle or G…"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <p className="hint">
          {to && !payee ? (
            "That isn't an email address, an X handle or a Stellar address."
          ) : payee?.kind === "email" ? (
            "They collect it by sending one email from this address. They don't need an account."
          ) : payee?.kind === "handle" ? (
            "Whoever has this handle on X collects it. They don't need an account."
          ) : payee ? (
            "They get the dollars at once."
          ) : (
            <>
              Nobody to pay?{" "}
              <button
                type="button"
                className="link"
                disabled={task.isBusy}
                onClick={() => task.run("Opening a practice shop", async () => setTo((await newAccount()).publicKey()))}
              >
                Use a practice shop
              </button>
            </>
          )}
        </p>
        <label className="field amount">
          <span>Amount</span>
          <span className="dollar">
            $
            <input inputMode="decimal" value={amountText} onChange={(event) => setAmountText(event.target.value.replace("$", ""))} />
          </span>
        </label>
        <fieldset className="choice">
          <legend>Pay with</legend>
          <label>
            <input type="radio" checked={isKeeping} onChange={() => setIsKeeping(true)} />
            <span>
              <b>XLM that I keep</b>
              <small>You have {format.xlm(account.balances.xlm)}</small>
            </span>
          </label>
          <label>
            <input type="radio" checked={!isKeeping} onChange={() => setIsKeeping(false)} />
            <span>
              <b>Dollars</b>
              <small>
                {account.balances.dollars ? `You have ${format.dollars(account.balances.dollars)}` : "You have none. The app gets you test dollars."}
              </small>
            </span>
          </label>
        </fieldset>
        {waits && (
          <label className="field inline">
            <span>If nobody collects it, it can come back after</span>
            <select value={time} onChange={(event) => setTime(event.target.value as keyof typeof TIMES)}>
              {Object.keys(TIMES).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
        <button className="button" disabled={!canPay}>
          {amount ? `Pay ${format.dollars(amount)}` : "Pay"}
        </button>
        <p className="report" role="status">
          {task.step ? `${task.step}…` : isTooMuch ? `This needs ${format.xlm(kept!)}, more than you have.` : ""}
        </p>
        {task.problem && <p className="problem" role="alert">{task.problem}</p>}
      </form>

      <section className="ground">
        {isKeeping ? (
          <div className="inner">
            <h2>{kept && amount ? `${format.xlm(kept)} is set aside, not sold` : "Your XLM is set aside, not sold"}</h2>
            <p>
              Blend lends the {amount ? format.dollars(amount) : "dollars"} against it
              {lending && `, at ${(lending.interest * 100).toFixed(0)}% a year today`}. Pay the loan off whenever you like, or let
              one of these prices do it.
            </p>
            <PriceScale marks={{ ...limits, now }} realPrice={account.realPrice} onLimits={setLimits} />
            {kept && amount && (
              <Outcomes amount={amount} kept={kept} low={low} high={high} />
            )}
          </div>
        ) : (
          <div className="inner">
            <h2>Your XLM isn't touched</h2>
            <p>
              The dollars leave your account now.
              {waits && " They wait in a contract that nobody owns, and only the person you named can collect them."}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

export function Outcomes({ amount, kept, low, high }: { amount: bigint; kept: bigint; low: bigint; high: bigint }) {
  const row = (when: string, price: bigint) => {
    const sold = xlmToSell(amount, price);
    return (
      <div>
        <dt>
          {when} {format.price(price)}
        </dt>
        <dd>
          {format.xlm(sold)} is sold to pay off the loan, and <b>{format.xlm(kept - sold)} comes back</b>.
        </dd>
      </div>
    );
  };
  return (
    <dl className="outcomes">
      {row("If XLM falls to", low)}
      {row("If XLM rises to", high)}
    </dl>
  );
}

const recipientFor = async (payee: format.Payee): Promise<Recipient> =>
  payee.kind === "address"
    ? { tag: "Address", values: [payee.value] }
    : payee.kind === "email"
      ? toEmail(payee.value)
      : toHandle(payee.value);
