// The practice account of this browser, and the state of everything it has paid.
// Its key has no value, so it is kept in plain storage.

import { Keypair } from "@stellar/stellar-sdk";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  addresses,
  readBalances,
  readLendingTerms,
  readPayment,
  readPrice,
  type Balances,
  type LendingTerms,
  type PaymentView,
} from "./lib/chain";
import { explain } from "./lib/explain";
import { isOpen, readHistory } from "./lib/history";
import { giveDollars, newAccount } from "./lib/practice";
import { Wordmark } from "./parts/Mark";

interface AccountState {
  key: Keypair;
  address: string;
  balances: Balances;
  /** The price that this account's payments go by, and the real one. */
  price: bigint;
  realPrice: bigint;
  lending: LendingTerms;
  /** The payments that can still change, by their id. */
  payments: Record<string, PaymentView>;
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

async function readAll(): Promise<Omit<AccountState, "refresh">> {
  const key = await (opening ??= openAccount());
  const address = key.publicKey();
  const [balances, price, realPrice, lending, views] = await Promise.all([
    readBalances(address),
    readPrice(address),
    readPrice(addresses.desk),
    readLendingTerms(),
    Promise.all(
      readHistory()
        .filter(isOpen)
        .map(({ id }) => readPayment(id)),
    ),
  ]);
  return {
    key,
    address,
    balances,
    price,
    realPrice,
    lending,
    payments: Object.fromEntries(views.flatMap((view) => (view ? [[view.id, view]] : []))),
  };
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<AccountState, "refresh"> | null>(null);
  const [problem, setProblem] = useState("");
  const refresh = useCallback(async () => setState(await readAll()), []);

  useEffect(() => {
    refresh().catch((error) => {
      opening = undefined;
      setProblem(explain(error));
    });
    const timer = setInterval(() => refresh().catch(() => {}), 30_000);
    return () => clearInterval(timer);
  }, [refresh]);

  if (state) return <Account value={{ ...state, refresh }}>{children}</Account>;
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

/** Makes sure that the account has `amount` dollars. Test dollars are free. */
export async function topUp({ key, balances }: AccountState, amount: bigint) {
  if (balances.dollars < amount) await giveDollars(key.publicKey(), amount - balances.dollars);
}
