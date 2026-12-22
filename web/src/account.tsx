// The practice account of this browser, and the state of everything it has paid.
// Its key has no value, so it is kept in plain storage.

import { Keypair } from "@stellar/stellar-sdk";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  addresses,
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
} from "./lib/chain";
import { explain } from "./lib/explain";
import { isOpen, readHistory, useHistory, type Entry } from "./lib/history";
import { recoverPayments } from "./lib/pending";
import { giveDollars, newAccount } from "./lib/practice";
import { startBook, useTrades } from "./lib/trades";
import { readTrading, type Board, type OpenTrade } from "./lib/trading";
import { Wordmark } from "./parts/Mark";

interface AccountState {
  key: Keypair;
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

/** One account per browser, even if the page renders twice. */
let opening: Promise<Keypair> | undefined;
async function openAccount(): Promise<Keypair> {
  const stored = localStorage.getItem(STORED);
  if (stored) return Keypair.fromSecret(stored);
  const key = await newAccount();
  localStorage.setItem(STORED, key.secret());
  return key;
}

type Read = Omit<AccountState, "refresh" | "isBehind">;
async function readAll(): Promise<Read> {
  const key = await (opening ??= openAccount());
  await recoverPayments();
  const address = key.publicKey();
  const [balances, price, realPrice, lending, earning, trading, views] = await Promise.all([
    readBalances(address),
    readPrice(address),
    readPrice(addresses.desk),
    readLendingTerms(),
    readEarning(address),
    // Paying has to work even when a price feed doesn't.
    readTrading(address).catch((error) => (console.warn(error), { board: {}, openTrades: [] })),
    Promise.all(
      readHistory()
        .filter(isOpen)
        .map(({ id }) => readPayment(id)),
    ),
  ]);
  startBook(price);
  return {
    key,
    address,
    balances,
    price,
    realPrice,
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
    openFeePayer().catch(() => {}); // Opens again when it is needed.
    refresh().catch((error) => {
      opening = undefined;
      setProblem(explain(error));
    });
    const timer = setInterval(() => refresh().catch(() => {}), 30_000);
    return () => clearInterval(timer);
  }, [refresh]);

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
        <p role="status">Opening your practice account, with 10,000 test XLM</p>
      )}
    </main>
  );
}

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
export const GIFT = 500n * ONE;

/** Makes sure that the account has `amount` dollars. Test dollars are free. */
export async function topUp({ key, balances }: AccountState, amount: bigint) {
  if (balances.dollars >= amount) return;
  await giveDollars(key.publicKey(), amount - balances.dollars);
  // The next question may go to a server that is a moment behind.
  for (let tries = 0; tries < 10 && (await readBalances(key.publicKey())).dollars < amount; tries++) {
    await new Promise((done) => setTimeout(done, 1_000));
  }
}
