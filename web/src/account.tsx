// The practice account of this browser. Its key has no value, so it is kept in plain storage.

import { Keypair } from "@stellar/stellar-sdk";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { addresses, readBalances, readPrice, type Balances } from "./lib/chain";
import { explain } from "./lib/explain";
import { giveDollars, newAccount } from "./lib/practice";

interface AccountState {
  key: Keypair;
  balances: Balances;
  /** The price that this account's payments go by, and the real one. */
  price: bigint;
  realPrice: bigint;
  refresh: () => Promise<void>;
}

const Account = createContext<AccountState | null>(null);
const STORED = "kept.account";

/** One account per browser, even if the page renders twice. */
let opening: Promise<Keypair> | undefined;
async function openAccount(): Promise<Keypair> {
  const stored = localStorage.getItem(STORED);
  if (stored) return Keypair.fromSecret(stored);
  const key = await newAccount();
  localStorage.setItem(STORED, key.secret());
  return key;
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<AccountState, "refresh"> | null>(null);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    const key = await (opening ??= openAccount());
    const [balances, price, realPrice] = await Promise.all([
      readBalances(key.publicKey()),
      readPrice(key.publicKey()),
      readPrice(addresses.desk),
    ]);
    setState({ key, balances, price, realPrice });
  }, []);

  useEffect(() => {
    load().catch((error) => {
      opening = undefined;
      setProblem(explain(error));
    });
    const timer = setInterval(() => load().catch(() => {}), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  if (state) return <Account value={{ ...state, refresh: load }}>{children}</Account>;
  return (
    <main className="alone">
      {problem ? (
        <>
          <h1>The practice account didn't open.</h1>
          <p>{problem}</p>
          <button className="button" onClick={() => location.reload()}>Try again</button>
        </>
      ) : (
        <>
          <h1>Opening a practice account</h1>
          <p role="status">It gets 10,000 test XLM on Stellar's test network. This takes about ten seconds.</p>
        </>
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
