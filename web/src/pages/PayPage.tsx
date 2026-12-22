import { Backspace, CaretUpDown, MagnifyingGlass, Scan, SlidersHorizontal, Storefront } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { topUp, useAccount } from "../account";
import { preparePayment, prepareTransfer, type Limits, type Prepared, type Recipient } from "../lib/chain";
import { toEmail, toHandle } from "../lib/claim";
import * as format from "../lib/format";
import { remember } from "../lib/history";
import { newAccount } from "../lib/practice";
import { xlmToKeep, xlmToSell } from "../lib/terms";
import { Avatar, Coin, Line, Problem, TopBar } from "../parts/bits";
import { PriceRange, PriceSliders } from "../parts/PriceRange";
import { Sheet } from "../parts/Sheet";
import { Slide } from "../parts/Slide";
import { useTask } from "../parts/useTask";
import { payLink, recentPeople } from "./HomePage";

/** The prices that sell, until the payer picks others: percentages of today's price. */
export const STANDARD = { low: 75n, high: 130n };
const WAITS = { "10 minutes": 600, "1 day": 86_400, "7 days": 604_800, "30 days": 2_592_000 };
type Wait = keyof typeof WAITS;

export function PayPage({ query }: { query: URLSearchParams }) {
  const to = query.get("to") ?? "";
  const person = format.readPerson(to);
  return person ? <AmountStep key={person.value} person={person} start={query.get("amount") ?? ""} /> : <PersonStep start={to} />;
}

function PersonStep({ start }: { start: string }) {
  const [text, setText] = useState(start);
  const person = format.readPerson(text);
  const people = recentPeople().filter(({ name, value }) => `${name} ${value}`.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <>
      <TopBar title="Pay">
        <a href="#/scan" aria-label="Scan a code">
          <Scan />
        </a>
      </TopBar>
      <main className="page">
        <form
          className="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (person) location.hash = payLink(person);
          }}
        >
          <MagnifyingGlass />
          <input
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Email, @handle or address"
            aria-label="Who to pay"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </form>
        {person ? (
          <a href={payLink(person)}>
            <Line icon={<Avatar person={person} />} title={person.name} detail={EXPLAINED[person.kind]} />
          </a>
        ) : (
          <>
            {people.map((one) => (
              <a key={one.value} href={payLink(one)}>
                <Line icon={<Avatar person={one} />} title={one.name} detail={one.detail} />
              </a>
            ))}
            {!text && <PracticeShop />}
            {text && !people.length && (
              <p className="quiet">Type a whole email address, an X handle with its @, or a Stellar address.</p>
            )}
          </>
        )}
      </main>
    </>
  );
}

/** Someone to pay for whoever only wants to try the app. */
export function PracticeShop() {
  const task = useTask();
  const open = () =>
    task.run("Opening a shop on the test network", async () => {
      const address = (await newAccount()).publicKey();
      format.addPracticeShop(address);
      location.hash = `#/pay?to=${address}`;
    });
  return (
    <>
      <button className="wide" disabled={task.isBusy} onClick={open}>
        <Line
          icon={
            <span className="avatar plain">
              <Storefront />
            </span>
          }
          title="A practice shop"
          detail={task.step ? `${task.step}…` : "Nobody to pay? Try it with this one"}
        />
      </button>
      <Problem text={task.problem} />
    </>
  );
}

const EXPLAINED = {
  email: "Only the owner of this inbox can collect it",
  handle: "Only whoever has this handle on X can collect it",
  address: "Gets the dollars at once",
};

function AmountStep({ person, start }: { person: format.Person; start: string }) {
  const { balances, price, lending } = useAccount();
  const [text, setText] = useState(start);
  const [note, setNote] = useState("");
  const [isKeeping, setIsKeeping] = useState(true);
  const [open, setOpen] = useState<"" | "source" | "review">("");
  const [limits, setLimits] = useState<Limits>({ low: (price * STANDARD.low) / 100n, high: (price * STANDARD.high) / 100n });

  const amount = format.readDollars(text);
  const kept = amount && xlmToKeep(amount, limits.low, lending.lends);
  const isTooMuch = isKeeping && kept !== null && kept > balances.xlm;

  const press = (key: string) =>
    setText((old) => {
      if (key === "back") return old.slice(0, -1);
      const next = key === "." && !old ? "0." : old === "0" && key !== "." ? key : old + key;
      return /^\d{1,6}(\.\d{0,2})?$/.test(next) ? next : old;
    });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (open || event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement) return;
      if (/^[\d.]$/.test(event.key)) press(event.key);
      else if (event.key === "Backspace") press("back");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  const source = isKeeping
    ? {
        of: "xlm" as const,
        title: "Keep my XLM",
        detail: kept && !isTooMuch ? `${format.xlm(kept)} set aside` : `You have ${format.xlm(balances.xlm)}`,
      }
    : { of: "dollars" as const, title: "Dollars", detail: `You have ${format.dollars(balances.dollars)}` };
  return (
    <div className="paying">
      <TopBar
        back="#/pay"
        title={<Line icon={<Avatar person={person} size={36} />} title={person.name} detail={person.detail} />}
      />
      <main>
        <output className={text ? "sum" : "sum empty"} aria-label="Amount">
          <sup>$</sup>
          {text || "0"}
        </output>
        <input
          className="note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Add a note"
          aria-label="Note"
          maxLength={60}
        />
        <button className="source" onClick={() => setOpen("source")}>
          <Line
            icon={<Coin of={source.of} />}
            title={source.title}
            detail={isTooMuch ? `That needs ${format.xlm(kept!)}, more than you have` : source.detail}
            end={<CaretUpDown />}
          />
        </button>
        <div className="keys">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((key) => (
            <button key={key} onClick={() => press(key)}>
              {key}
            </button>
          ))}
          <button aria-label="Delete" onClick={() => press("back")}>
            <Backspace weight="light" />
          </button>
        </div>
        <button className="button" disabled={!amount || isTooMuch} onClick={() => setOpen("review")}>
          Review
        </button>
      </main>
      {open === "source" && (
        <Sheet label="Pay with" onClose={() => setOpen("")}>
          <h2>Pay with</h2>
          {[true, false].map((keeps) => (
            <button
              key={String(keeps)}
              className="option"
              aria-pressed={keeps === isKeeping}
              onClick={() => {
                setIsKeeping(keeps);
                setOpen("");
              }}
            >
              <Line
                icon={<Coin of={keeps ? "xlm" : "dollars"} />}
                title={keeps ? "Keep my XLM" : "Dollars"}
                detail={
                  keeps
                    ? `Blend lends the dollars against it, at ${(lending.interest * 100).toFixed(0)}% a year today`
                    : balances.dollars
                      ? `You have ${format.dollars(balances.dollars)}`
                      : "The app gets you free test dollars"
                }
              />
            </button>
          ))}
        </Sheet>
      )}
      {open === "review" && amount && kept && (
        <Review
          person={person}
          amount={amount}
          note={note}
          kept={isKeeping ? kept : null}
          limits={limits}
          onLimits={setLimits}
          onClose={() => setOpen("")}
        />
      )}
    </div>
  );
}

const recipientFor = (person: format.Person): Recipient | Promise<Recipient> =>
  person.kind === "address"
    ? { tag: "Address", values: [person.value] }
    : person.kind === "email"
      ? toEmail(person.value)
      : toHandle(person.value);

function Review({
  person,
  amount,
  note,
  kept,
  limits,
  onLimits,
  onClose,
}: {
  person: format.Person;
  amount: bigint;
  note: string;
  /** XLM to set aside, or `null` to pay with dollars. */
  kept: bigint | null;
  limits: Limits;
  onLimits: (limits: Limits) => void;
  onClose: () => void;
}) {
  const account = useAccount();
  const { price, lending } = account;
  const trial = useTask();
  const paying = useTask();
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [wait, setWait] = useState<Wait>("30 days");
  const [isEditing, setIsEditing] = useState(false);
  const isWaiting = person.kind !== "address";
  const first = person.kind === "email" ? person.name.split(" ")[0] : person.name;

  // Every change runs the payment on the network without sending it. This finds its fee and any problem.
  useEffect(() => {
    if (isEditing) return;
    let isStale = false;
    setPrepared(null);
    trial.run("Checking with the network", async () => {
      await Promise.resolve();
      if (isStale) return;
      if (kept === null) await topUp(account, amount);
      const expires = BigInt(Math.floor(Date.now() / 1000) + WAITS[wait]);
      const next =
        kept === null && person.kind === "address"
          ? await prepareTransfer(account.key, person.value, amount)
          : await preparePayment(account.key, {
              recipient: await recipientFor(person),
              amount,
              keep: kept === null ? undefined : { xlm: kept, limits },
              expires,
            });
      if (!isStale) setPrepared(next);
    });
    return () => void (isStale = true);
  }, [isEditing, wait]);

  const submit = () =>
    paying.run("Paying", async () => {
      const { id, send } = prepared!;
      const { hash } = await send();
      remember(
        {
          id: id ?? hash,
          isReceived: false,
          isTransfer: id === null,
          person: person.kind === "handle" ? person.name : person.value,
          note: note.trim(),
          amount: amount.toString(),
          keptXlm: kept?.toString() ?? null,
        },
        hash,
      );
      await account.refresh().catch(() => {});
      location.hash = `#/paid/${id ?? hash}`;
    });

  const back = (at: bigint) => `${format.xlm(kept! - xlmToSell(amount, at), 0)} comes back`;
  return (
    <Sheet label="Review" onClose={() => !paying.isBusy && onClose()}>
      <div className="review">
        <Avatar person={person} size={60} />
        <h2>{format.dollars(amount)}</h2>
        <b>to {person.name}</b>
        <small>{person.detail}</small>
      </div>
      {kept !== null && (
        <div className="panel">
          <Line
            icon={<Coin of="xlm" size={34} />}
            title={`${format.xlm(kept)} kept, not sold`}
            detail={`Worth ${format.worth(kept, price)} today`}
            end={
              <button
                className="round"
                aria-label={isEditing ? "Done" : "Change the prices"}
                aria-pressed={isEditing}
                onClick={() => setIsEditing(!isEditing)}
              >
                {isEditing ? "Done" : <SlidersHorizontal />}
              </button>
            }
          />
          {isEditing ? (
            <PriceSliders limits={limits} price={price} onChange={onLimits} />
          ) : (
            <PriceRange limits={limits} price={price} labels={["Falls to", "Rises to"]} />
          )}
          <div className="outcomes">
            <span>{back(limits.low)}</span>
            <span>{back(limits.high)}</span>
          </div>
        </div>
      )}
      <dl>
        {kept !== null && (
          <>
            <dt>Interest</dt>
            <dd>About {format.dollars(BigInt(Math.round((Number(amount) * lending.interest) / 12)))} a month</dd>
          </>
        )}
        <dt>Network fee</dt>
        <dd>{prepared ? `Up to ${format.xlm(prepared.fee, 0)} on testnet` : trial.problem ? "Unknown" : "Checking…"}</dd>
        {isWaiting && (
          <>
            <dt>If {first} doesn't collect</dt>
            <dd>
              <select aria-label="Take it back after" value={wait} onChange={(event) => setWait(event.target.value as Wait)}>
                {Object.keys(WAITS).map((name) => (
                  <option key={name} value={name}>
                    Back after {name}
                  </option>
                ))}
              </select>
            </dd>
          </>
        )}
      </dl>
      <Problem text={trial.problem || paying.problem} />
      <Slide
        label="Slide to pay"
        busyLabel={paying.step ? "Paying" : trial.step && !isEditing ? "Checking" : ""}
        isDisabled={!prepared || paying.isBusy || isEditing}
        onDone={submit}
      />
    </Sheet>
  );
}
