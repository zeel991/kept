// Sells when the live price reaches one of a payment's limits. Anyone may do that for a payment. On the
// real network the keeper does (see `services/keeper`), and in practice this open app has to.

import { Keypair } from "@stellar/stellar-sdk";
import { useEffect, useRef } from "react";
import { useAccount } from "../account";
import { ONE, readBalances, sellToClose } from "../lib/chain";
import { addEvent } from "../lib/history";
import { percentOf } from "../lib/market";
import { isPractice } from "../lib/network";
import { newCaller } from "../lib/practice";
import { rememberSale } from "../lib/trades";

/** The contract itself refuses a price that is too far from the live one. */
const ANY_AMOUNT = 1_000_000_000n * ONE;

export function useWatch() {
  const { key, balances, price, realPrice, payments, refresh } = useAccount();
  const isSelling = useRef(false);
  useEffect(() => {
    // Soroswap doesn't have the practice price. Practice.tsx takes care of those sales.
    if (!isPractice || isSelling.current || percentOf(price, realPrice) !== 100) return;
    const reached = Object.values(payments).find(
      ({ loan }) => loan && (price <= loan.limits.low || price >= loan.limits.high),
    );
    if (!reached) return;
    isSelling.current = true;
    const sell = async () => {
      const { id } = reached;
      const { owed, xlm } = reached.loan!;
      const { hash } = await sellToClose(id, key instanceof Keypair ? key : await newCaller(), ANY_AMOUNT);
      const back = (await readBalances(key.publicKey())).xlm - balances.xlm;
      addEvent(id, "sold", hash);
      rememberSale({ xlm: xlm - back, dollars: owed, hash, place: "Soroswap" });
      await refresh();
    };
    // Someone else may have been faster, or Soroswap's price is off. The next look decides again.
    sell()
      .catch(console.warn)
      .finally(() => (isSelling.current = false));
  }, [price, payments]);
}
