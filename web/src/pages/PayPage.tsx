import { CaretUpDown, MagnifyingGlass, Scan, SlidersHorizontal, Storefront } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { topUp, useAccount, usePosition } from "../account";
import {
  atMost,
  MOST_SWAP,
  ONE,
  preparePayment,
  prepareTakingOut,
  prepareTransfer,
  type Limits,
  type Prepared,
  type Recipient,
} from "../lib/chain";
import { newSecret, secretText, toEmail, toHandle, UnsignedError } from "../lib/claim";
import { canCross, CHAINS, prepareCrossing, readFloat, type CrossingSource } from "../lib/crossing";
import * as format from "../lib/format";
import { paySelling, type Quote } from "../lib/market";
import { hasInbox } from "../lib/inbox";
import { isFree, isPractice, network } from "../lib/network";
import { expectPayment, recordPayment, type Draft } from "../lib/pending";
import { newAccount } from "../lib/practice";
import { SPARE, xlmToKeep, xlmToSell } from "../lib/terms";
import { profitOn } from "../lib/trades";
import { mostPartFor, partFor, payFromTrade, worthOf, type OpenTrade } from "../lib/trading";
import { Amount, Avatar, Coin, Line, Problem, TopBar } from "../parts/bits";
import { sideOf } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { Keypad, Sum } from "../parts/Keypad";
import { PriceRange, PriceSliders } from "../parts/PriceRange";
import { Sheet } from "../parts/Sheet";
import { Slide } from "../parts/Slide";
import { Gain } from "../parts/TradeLine";
import { useQuote } from "../parts/useQuote";
import { useTask } from "../parts/useTask";
import { recentPeople } from "./HomePage";

export const payLink = (person: format.Person, from?: string) =>
  `#/pay?to=${encodeURIComponent(person.kind === "handle" ? person.name : person.value)}${from ? `&from=${from}` : ""}`;

/** The prices that sell, until the payer picks others: percentages of today's price. */
export const STANDARD = { low: 75n, high: 130n };
const WAITS = { "10 minutes": 600, "1 day": 86_400, "7 days": 604_800, "30 days": 2_592_000 };
type Wait = keyof typeof WAITS;
/** What the dollars come from: a loan against XLM, a sale of it, the person's own, which may be earning, or a trade. */
type Source = "keep" | "sell" | "dollars" | "earning" | `trade-${number}`;
/** These pay out at once, so they can't wait for someone to collect. */
const isAtOnce = (source: Source) => source === "sell" || source === "earning" || source.startsWith("trade");
/** Whether this app can pay them here. */
const canPay = (person: format.Person) =>
  person.kind === "address" || (person.kind === "chain" ? canCross : hasInbox);
/** What can pay them. A payment that waits can't come from what pays out at once. To another chain,
 * the dollars come from the person, a trade or a sale, but not from a loan or Blend. */
const canPayWith = (person: format.Person, source: Source) =>
  person.kind === "address" ||
  (person.kind === "chain" ? source !== "keep" && source !== "earning" : !isAtOnce(source));

export function PayPage({ query }: { query: URLSearchParams }) {
  const { address } = useAccount();
  const to = query.get("to") ?? "";
  const wanted = query.get("from") ?? "";
  const from = /^(keep|dollars|trade-\d+)$/.test(wanted) ? (wanted as Source) : undefined;
  const person = format.readPerson(to);
  if (!person || person.value === address || !canPay(person))
    return <PersonStep start={to} from={from} />;
  return <AmountStep key={person.value} person={person} start={format.readDollars(query.get("amount") ?? "") ? query.get("amount")! : ""} from={from} />;
}

function PersonStep({ start, from }: { start: string; from?: Source }) {
  const { address } = useAccount();
  const [text, setText] = useState(start);
  const person = format.readPerson(text);
  const people = recentPeople().filter(({ name, value }) =>
    `${name} ${value}`.toLowerCase().includes(text.trim().toLowerCase()),
  );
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
            if (person && person.value !== address && canPay(person))
              location.hash = payLink(person, from);
          }}
        >
          <MagnifyingGlass />
          <input
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={hasInbox ? "Email, @handle or address" : "A Stellar address"}
            aria-label="Who to pay"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </form>
        {person?.value === address ? (
          <p className="quiet">That is your own address. Pay someone else.</p>
        ) : person && !canPay(person) ? (
          <p className="quiet">
            {person.kind === "chain"
              ? "Paying an address on another chain isn't open here yet. Pay a Stellar address for now."
              : "Paying an email address or a handle on X isn't open here yet. Pay a Stellar address for now."}
          </p>
        ) : person ? (
          <a href={payLink(person, from)}>
            <Line icon={<Avatar person={person} />} title={person.name} detail={EXPLAINED[person.kind]} />
          </a>
        ) : (
          <>
            {people.map((one) => (
              <a key={one.value} href={payLink(one, from)}>
                <Line icon={<Avatar person={one} />} title={one.name} detail={one.detail} />
              </a>
            ))}
            {isPractice && !text && !people.some(({ value }) => format.practiceShops().includes(value)) && (
              <PracticeShop from={from} />
            )}
            {text && !people.length && (
              <p className="quiet">
                Type a whole email address, an X handle with its @, a Stellar address, or a 0x address on another chain.
              </p>
            )}
          </>
        )}
      </main>
    </>
  );
}

/** Someone to pay for whoever only wants to try the app. It opens once, and is the same shop after that. */
export function usePracticeShop() {
  const task = useTask();
  const visit = (linkTo: (address: string) => string) => {
    const [shop] = format.practiceShops();
    if (shop) return void (location.hash = linkTo(shop));
    task.run("Opening a shop on the test network", async () => {
      const here = location.hash;
      const address = (await newAccount()).publicKey();
      format.addPracticeShop(address);
      if (location.hash === here) location.hash = linkTo(address);
    });
  };
  return { ...task, visit };
}

export function PracticeShop({ from }: { from?: Source }) {
  const task = usePracticeShop();
  return (
    <>
      <button
        className="wide"
        disabled={task.isBusy}
        onClick={() => task.visit((address) => payLink(format.readPerson(address)!, from))}
      >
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
  email: "They collect it by sending one email",
  handle: "They collect it with an email from X",
  address: "Gets the dollars at once",
  chain: "Gets USDC on Arc, Base, Ethereum or Arbitrum",
};

function AmountStep({ person, start, from }: { person: format.Person; start: string; from?: Source }) {
  const { balances, price, lending, earning, board, openTrades } = useAccount();
  const [text, setText] = useState(start);
  const [note, setNote] = useState("");
  const [source, setSource] = useState<Source>(() => {
    const own: Source = balances.dollars >= ONE ? "dollars" : "keep";
    if (person.kind === "chain") return from && canPayWith(person, from) ? from : "dollars";
    return !from || !canPayWith(person, from) ? own : from;
  });
  const [open, setOpen] = useState<"" | "source" | "review">("");
  const [limits, setLimits] = useState<Limits>({ low: (price * STANDARD.low) / 100n, high: (price * STANDARD.high) / 100n });

  const amount = format.readDollars(text);
  const kept = amount && xlmToKeep(amount, limits.low, lending.lends);
  const trades = openTrades.flatMap((trade) => {
    const now = board[trade.market];
    return now ? [{ trade, worth: worthOf(trade, now.price) }] : [];
  });
  const picked = trades.find(({ trade }) => source === `trade-${trade.number}`) ?? null;
  const { quote, refusal } = useQuote(false, source === "sell" ? amount : null);
  const needed = source === "keep" ? kept : source === "sell" ? quote && atMost(quote.xlm) + SPARE : null;
  const problem =
    !isFree && amount && amount > MOST_SWAP
      ? `For now, a payment can be up to ${format.dollars(MOST_SWAP)}`
      : needed && needed > balances.xlm
        ? `That needs ${format.xlm(needed)}, more than you have`
        : source === "sell" && amount && amount > MOST_SWAP
          ? `One sale can be up to ${format.dollars(MOST_SWAP)}`
          : source === "earning" && amount && amount > earning
            ? `Only ${format.dollars(earning)} is earning`
            : picked && amount && amount > picked.worth
              ? `This trade is worth ${format.dollars(picked.worth)}`
              : !isPractice && source === "dollars" && amount && amount > balances.dollars
                ? `You have ${format.dollars(balances.dollars)}`
                : refusal;

  // Not every provider signs its email. It is better to know that before typing an amount.
  const [unsigned, setUnsigned] = useState("");
  useEffect(() => {
    if (person.kind !== "email") return;
    let isStale = false;
    toEmail(person.value, newSecret()).catch((error: Error) => {
      if (!isStale && error instanceof UnsignedError) setUnsigned(error.message);
    });
    return () => void (isStale = true);
  }, [person.value]);

  const have = `You have ${format.xlm(balances.xlm)}`;
  const xlm = <Coin of="xlm" />;
  const cash = <Coin of="dollars" />;
  const sources: Record<string, { icon: ReactNode; title: string; detail: string; about: string }> = {
    keep: {
      icon: xlm,
      title: "Keep my XLM",
      detail: kept ? `Borrow, with ${format.xlm(kept)} set aside` : have,
      about: `Borrow the dollars from Blend against it, at ${(lending.interest * 100).toFixed(0)}% a year${isPractice ? " on the test network" : ""}`,
    },
    sell: {
      icon: xlm,
      title: "Sell just enough XLM",
      detail: quote ? `${format.xlm(quote.xlm)} sold on ${quote.venue}` : have,
      about: "Takes your profit or loss on that part, and leaves no loan",
    },
    dollars: {
      icon: cash,
      title: "Dollars",
      detail: `You have ${format.dollars(balances.dollars)}`,
      about:
        balances.dollars || !isPractice
          ? `You have ${format.dollars(balances.dollars)}`
          : "The app gets you free test dollars",
    },
    earning: {
      icon: cash,
      title: "Dollars in Earn",
      detail: `${format.dollars(earning)} at Blend`,
      about: "They go straight from Blend to the shop, and the rest keeps earning interest",
    },
  };
  for (const { trade, worth } of trades) {
    sources[`trade-${trade.number}`] = {
      icon: <MarketIcon symbol={trade.market} size={38} />,
      title: `Your trade: ${sideOf(trade.market, trade.is_up)}`,
      detail: `Worth ${format.dollars(worth)} now`,
      about: `Closes just enough of it. It is worth ${format.dollars(worth)} now`,
    };
  }
  const choices = (Object.keys(sources) as Source[]).filter(
    (one) => canPayWith(person, one) && (one !== "earning" || earning > 0n),
  );
  const shown = sources[source] ?? sources.keep;
  return (
    <div className="paying">
      <TopBar
        back="#/pay"
        title={<Line icon={<Avatar person={person} size={36} />} title={person.name} detail={person.detail} />}
      />
      <main>
        <Sum text={text} />
        <input
          className="note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Add a note"
          aria-label="Note"
          maxLength={60}
        />
        <button className="source" onClick={() => setOpen("source")}>
          <Line icon={shown.icon} title={shown.title} detail={problem ? <span className="wrong">{problem}</span> : shown.detail} end={<CaretUpDown />} />
        </button>
        {from?.startsWith("trade-") && (person.kind === "email" || person.kind === "handle") && (
          <p className="small">A trade can only pay a shop or another Stellar address, so this comes from elsewhere.</p>
        )}
        <Problem text={unsigned} />
        <Keypad onChange={setText} isOff={open !== ""} />
        <button
          className="button"
          disabled={!amount || problem !== "" || unsigned !== "" || (source === "sell" && !quote)}
          onClick={() => setOpen("review")}
        >
          Review
        </button>
      </main>
      {open === "source" && (
        <Sheet label="Pay with" onClose={() => setOpen("")}>
          <h2>Pay with</h2>
          {choices.map((one) => (
            <button
              key={one}
              className="option"
              aria-pressed={one === source}
              onClick={() => {
                setSource(one);
                setOpen("");
              }}
            >
              <Line icon={sources[one].icon} title={sources[one].title} detail={sources[one].about} />
            </button>
          ))}
        </Sheet>
      )}
      {open === "review" && amount && (
        <Review
          person={person}
          amount={amount}
          note={note}
          kept={source === "keep" ? kept : null}
          quote={quote}
          picked={picked}
          isEarning={source === "earning"}
          limits={limits}
          onLimits={setLimits}
          onClose={() => setOpen("")}
        />
      )}
    </div>
  );
}

const recipientFor = (person: format.Person, secret: Uint8Array): Recipient | Promise<Recipient> =>
  person.kind === "address"
    ? { tag: "Address", values: [person.value] }
    : person.kind === "email"
      ? toEmail(person.value, secret)
      : toHandle(person.value, secret);

function Review({
  person,
  amount,
  note,
  kept,
  quote,
  picked: open,
  isEarning,
  limits,
  onLimits,
  onClose,
}: {
  person: format.Person;
  amount: bigint;
  note: string;
  /** XLM to set aside, or a quote for selling it. Without either, this pays with dollars. */
  kept: bigint | null;
  quote: Quote | null;
  /** The trade that pays, and what it is worth. */
  picked: { trade: OpenTrade; worth: bigint } | null;
  /** Whether the dollars come straight out of Blend. */
  isEarning: boolean;
  limits: Limits;
  onLimits: (limits: Limits) => void;
  onClose: () => void;
}) {
  const account = useAccount();
  const { price, lending } = account;
  const { cost } = usePosition();
  // The trade shrinks as soon as it has paid. This keeps showing what was agreed until the receipt opens.
  const [sent, setSent] = useState<typeof open>(null);
  const picked = sent ?? open;
  const asked = picked ? "trading" : quote ? "market" : "payment";
  const trial = useTask(asked);
  const paying = useTask(asked);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  // The secret in the link of the payment that is prepared.
  const secret = useRef<Uint8Array | null>(null);
  const [wait, setWait] = useState<Wait>("7 days");
  const [chain, setChain] = useState("arc");
  const [isEditing, setIsEditing] = useState(false);
  const isOtherChain = person.kind === "chain";
  const isWaiting = person.kind === "email" || person.kind === "handle";
  const first = person.kind === "email" ? person.name.split(" ")[0] : person.name;

  // Every change runs the payment on the network without sending it. This finds its fee and any problem.
  useEffect(() => {
    if (isEditing) return;
    let isStale = false;
    setPrepared(null);
    trial.restart("Checking with the network", async () => {
      await Promise.resolve();
      if (isStale) return;
      if (isOtherChain) {
        const float = await readFloat();
        if (float < amount) {
          throw new Error(
            float < ONE
              ? "Circle's test USDC for other chains has run out for now. Try again in a few hours."
              : `For now, up to ${format.dollars(float)} can go to another chain`,
          );
        }
        let from: CrossingSource;
        if (quote) {
          if (quote.venue !== network.exchange) {
            throw new Error(`To another chain, XLM sells on ${network.exchange} only, and it can't fill this now. Pay with dollars.`);
          }
          from = { tag: "Sale", values: [atMost(quote.xlm)] };
        } else if (picked) {
          from = { tag: "Trade", values: [picked.trade.number, mostPartFor(picked.trade, picked.worth, amount)] };
        } else {
          await topUp(account, amount);
          from = { tag: "Dollars", values: undefined };
        }
        const crossing = await prepareCrossing(account.key, from, amount, CHAINS[chain], person.value);
        if (!isStale) setPrepared(crossing);
        return;
      }
      if (quote) {
        const sale = await paySelling(account.key, person.value, quote);
        if (!isStale) setPrepared(sale);
        return;
      }
      if (picked) {
        const payment = await payFromTrade(account.key, picked.trade, picked.worth, person.value, amount);
        if (!isStale) setPrepared(payment);
        return;
      }
      if (isEarning) {
        const payment = await prepareTakingOut(account.key, person.value, amount);
        if (!isStale) setPrepared(payment);
        return;
      }
      if (kept === null) await topUp(account, amount);
      const made = newSecret();
      const expires = BigInt(Math.floor(Date.now() / 1000) + WAITS[wait]);
      const next =
        kept === null && person.kind === "address"
          ? await prepareTransfer(account.key, person.value, amount)
          : await preparePayment(account.key, {
              recipient: await recipientFor(person, made),
              amount,
              keep: kept === null ? undefined : { xlm: kept, limits },
              expires,
            });
      if (!isStale) {
        secret.current = person.kind === "address" ? null : made;
        setPrepared(next);
      }
    });
    return () => void (isStale = true);
  }, [isEditing, wait, quote, chain]);

  const submit = () =>
    paying.run("Paying", async () => {
      setSent(open);
      const draft: Draft = {
        payment: {
          isReceived: false,
          isTransfer: false,
          person: person.kind === "handle" ? person.name : person.value,
          note: note.trim(),
          amount: amount.toString(),
          keptXlm: kept?.toString() ?? null,
          secret: picked || quote || !secret.current ? undefined : secretText(secret.current),
          chain: isOtherChain ? chain : undefined,
        },
        follow: picked ? { market: picked.trade.market, isUp: picked.trade.is_up, number: picked.trade.number } : undefined,
        sale: quote?.venue,
        sold: isOtherChain ? (picked ? partFor(picked.trade, picked.worth, amount) : quote?.xlm)?.toString() : undefined,
      };
      const { hash, id, sold } = await prepared!.send((hash) => expectPayment(draft, hash)).catch((error) => {
        setSent(null);
        throw error;
      });
      recordPayment(draft, hash, { id, sold });
      await account.refresh().catch(() => {});
      location.hash = `#/paid/${id ?? hash}`;
    });

  const part = picked && partFor(picked.trade, picked.worth, amount);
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
            title={`${format.xlm(kept)} set aside, not sold`}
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
            <PriceRange limits={limits} price={price} />
          )}
          <div className="outcomes">
            <span>{back(limits.low)}</span>
            <span>{back(limits.high)}</span>
          </div>
          {!isEditing && (
            <p className="small">At either price, just enough is sold to pay off what you borrow. The rest comes back.</p>
          )}
        </div>
      )}
      {quote && (
        <div className="panel">
          <Line
            icon={<Coin of="xlm" size={34} />}
            title={`${format.xlm(quote.xlm)} sold`}
            detail={`${quote.venue} pays ${format.rate(quote.rate)}`}
            end={<Amount value={<Gain value={profitOn(quote.xlm, amount, cost)} />} detail={profitOn(quote.xlm, amount, cost) < 0n ? "loss" : "profit"} />}
          />
        </div>
      )}
      {picked && part !== null && (
        <div className="panel">
          <Line
            icon={<MarketIcon symbol={picked.trade.market} size={34} />}
            title={`${format.dollars(part)} of what you put in`}
            detail={sideOf(picked.trade.market, picked.trade.is_up)}
            end={<Amount value={<Gain value={amount - part} />} detail={amount < part ? "loss" : "profit"} />}
          />
        </div>
      )}
      <dl>
        {picked && (
          <>
            <dt>Stays in the trade</dt>
            <dd>{format.dollars(picked.worth - amount)}</dd>
          </>
        )}
        {kept !== null && (
          <>
            <dt>You borrow</dt>
            <dd>{format.dollars(amount)} from Blend</dd>
            <dt>Interest</dt>
            <dd>
              {(lending.interest * 100).toFixed(0)}% a year, about{" "}
              {format.dollars(BigInt(Math.round((Number(amount) * lending.interest) / 12)))} a month
            </dd>
          </>
        )}
        {quote && (
          <>
            <dt>That price is</dt>
            <dd>{format.gap(quote.gap)}, with the fee</dd>
            <dt>Sells at most</dt>
            <dd>{format.xlm(atMost(quote.xlm))}</dd>
          </>
        )}
        {isOtherChain && (
          <>
            <dt>Arrives on</dt>
            <dd>
              <select aria-label="Arrives on" value={chain} onChange={(event) => setChain(event.target.value)}>
                {Object.entries(CHAINS).map(([key, one]) => (
                  <option key={key} value={key}>
                    {one.name}, its test network
                  </option>
                ))}
              </select>
            </dd>
            <dt>Arrives as</dt>
            <dd>USDC, through Circle</dd>
          </>
        )}
        <dt>Network fee</dt>
        <dd>
          {isPractice ? "Paid for you, on the test network" : prepared ? `At most ${format.xlm(prepared.fee, 2)}` : "Working it out…"}
        </dd>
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
      {isOtherChain && (
        <p className="small">
          Circle signs for it in a few minutes. Then the person you pay, or anyone, finishes it on {CHAINS[chain].name}.
          {isPractice && " Here, your test dollars swap one for one for Circle's test USDC."}
        </p>
      )}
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
