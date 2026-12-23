// The account that pays, and the state of everything it has paid. It is either in the person's own wallet
// or, only in practice, one that this browser made. Such a key has no value, so it is in plain storage.

import { Keypair } from "@stellar/stellar-sdk";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ONE,
  openFeePayer,
  readBalances,
  readEarning,
  readLendingTerms,
  readPayment,
  readPrice,
  type Balances,
  type LendingTerms,
  type Loan,
  type PaymentView,
  type Signer,
} from "./lib/chain";
import { explain } from "./lib/explain";
import { dollars } from "./lib/format";
import { isOpen, readHistory, useHistory, type Entry } from "./lib/history";
import { recoverPayments } from "./lib/pending";
import { isPractice, NOTICE, practice } from "./lib/network";
import { giveDollars, makeReady, openPracticeAccount } from "./lib/practice";
import { startBook, useTrades } from "./lib/trades";
import { readTrading, type Board, type OpenTrade } from "./lib/trading";
import { connected, walletOf } from "./lib/wallet";
import { ConnectWallet } from "./parts/ConnectWallet";
import { Wordmark } from "./parts/Mark";

interface AccountState {
  key: Signer;
  address: string;
  balances: Balances;
  /** The price that this account's payments go by, and the real one. */
  price: bigint;
  realPrice: bigint;
  lending: LendingTerms;
  /** Dollars at Blend, which earn until they are needed. */
  earning: bigint;
  /** The markets that have a price right now, and this person's trades there. */
  board: Board;
  openTrades: OpenTrade[];
  /** The payments that can still change, by their id. */
  payments: Record<string, PaymentView>;
  isBehind: boolean;
  refresh: () => Promise<void>;
}

const Account = createContext<AccountState | null>(null);
const STORED = "pata.account";
/** Only practice has accounts of its own. */
const hasAccount = isPractice || connected !== null;

/** One account per browser, even if the page renders twice. */
let opening: Promise<Signer> | undefined;
async function openAccount(): Promise<Signer> {
  if (connected) return walletOf(connected);
  const stored = localStorage.getItem(STORED);
  if (stored) {
    const key = Keypair.fromSecret(stored);
    makeReady(key);
    return key;
  }
  const key = await openPracticeAccount();
  localStorage.setItem(STORED, key.secret());
  return key;
}

/** What every account needs from the network can come while a new one is being made. */
const loadAhead = () =>
  Promise.all([
    readBalances(practice.desk),
    readEarning(practice.desk),
    readPrice(practice.desk),
    readLendingTerms(),
    readTrading(practice.desk),
  ]);

type Read = Omit<AccountState, "refresh" | "isBehind">;
async function readAll(): Promise<Read> {
  const key = await (opening ??= openAccount());
  await recoverPayments();
  const address = key.publicKey();
  const [balances, price, realPrice, lending, earning, trading, views] = await Promise.all([
    readBalances(address),
    readPrice(address),
    isPractice ? readPrice(practice.desk) : null,
    readLendingTerms(),
    readEarning(address),
    // Paying has to work even when a price feed doesn't.
    readTrading(address).catch((error) => (console.warn(error), { board: {}, openTrades: [] })),
    Promise.all(
      readHistory()
        .filter(isOpen)
        // One payment that can't be read mustn't keep the account from opening.
        .map(({ id }) => readPayment(id).catch((error) => (console.warn(id, error), null))),
    ),
  ]);
  startBook(price);
  return {
    key,
    address,
    balances,
    price,
    realPrice: realPrice ?? price,
    lending,
    earning,
    ...trading,
    payments: Object.fromEntries(views.flatMap((view) => (view ? [[view.id, view]] : []))),
  };
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Read | null>(null);
  const [problem, setProblem] = useState("");
  /** Whether the last tries to read the network failed, so that what is on the screen may be old. */
  const [isBehind, setIsBehind] = useState(false);
  const [isNew] = useState(() => isPractice && !connected && !localStorage.getItem(STORED));
  const looks = useRef({ started: 0, shown: 0, failed: 0 });
  const refresh = useCallback(async () => {
    const count = looks.current;
    const look = ++count.started;
    try {
      const next = await readAll();
      count.failed = 0;
      setIsBehind(false);
      // A look that began earlier may end later. What it saw is old by then.
      if (look > count.shown) setState(next);
      count.shown = Math.max(look, count.shown);
    } catch (error) {
      setIsBehind(++count.failed > 1);
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!hasAccount) return;
    if (isPractice) openFeePayer().catch(() => {}); // Opens again when it is needed.
    if (isNew) loadAhead().catch(() => {});
    refresh().catch((error) => {
      opening = undefined;
      setProblem(explain(error));
    });
    const timer = setInterval(() => refresh().catch(() => {}), 30_000);
    return () => clearInterval(timer);
  }, [refresh, isNew]);

  if (!hasAccount) return <Welcome />;
  if (state) return <Account value={{ ...state, isBehind, refresh }}>{children}</Account>;
  return (
    <main className="opening">
      <Wordmark size={64} />
      {problem ? (
        <>
          <p role="alert">{problem}</p>
          <button className="button light" onClick={() => location.reload()}>
            Try again
          </button>
        </>
      ) : (
        <>
          {isNew && <p className="idea">Pay straight from a trade, and keep the rest of it open.</p>}
          <p role="status">
            {isNew ? "Making you a practice account, with 10,000 test XLM" : "Opening your account"}
          </p>
        </>
      )}
    </main>
  );
}

/** Before anyone can pay with real money, they connect the wallet that has it. */
const Welcome = () => (
  <main className="opening">
    <Wordmark size={64} />
    <p>Pay straight from a trade, and keep the rest of it open. Your XLM and your dollars stay in your own wallet.</p>
    <ConnectWallet />
    <small>{NOTICE}</small>
  </main>
);

export function useAccount(): AccountState {
  return use(Account)!;
}

export interface Position {
  /** All of this person's XLM, and the part of it that stands behind payments. */
  held: bigint;
  kept: bigint;
  /** What one XLM cost on average, and what the live price was then. */
  cost: bigint;
  fair: bigint;
  loans: { entry: Entry; loan: Loan }[];
}

export function usePosition(): Position {
  const { balances, payments } = useAccount();
  const { cost, fair } = useTrades();
  const loans = useHistory()
    .filter(isOpen)
    .flatMap((entry) => {
      const loan = payments[entry.id]?.loan;
      return loan ? [{ entry, loan }] : [];
    });
  const kept = loans.reduce((sum, { loan }) => sum + loan.xlm, 0n);
  return { held: balances.xlm + kept, kept, cost: BigInt(cost!), fair: BigInt(fair!), loans };
}

/** The test dollars that someone gets who asks for some. */
export const GIFT = 200n * ONE;
/** What to fill an account up to when it has less than someone wants to spend, so that the next time needs no wait. */
export const withGift = (wanted: bigint, has: bigint) => (wanted > has + GIFT ? wanted : has + GIFT);

/** Makes sure that the account has `amount` dollars. In practice, dollars are free. */
export async function topUp({ key, balances }: AccountState, amount: bigint) {
  if (balances.dollars >= amount) return;
  if (!isPractice) throw new Error(`You need ${dollars(amount)} for this, and have ${dollars(balances.dollars)}.`);
  await giveDollars(key.publicKey(), amount - balances.dollars);
  // The next question may go to a server that is a moment behind.
  for (let tries = 0; tries < 10 && (await readBalances(key.publicKey())).dollars < amount; tries++) {
    await new Promise((done) => setTimeout(done, 1_000));
  }
}
