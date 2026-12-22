import { useEffect, useState } from "react";
import { useAccount } from "../account";
import { readQuote, type Quote } from "../lib/market";

/** What `dollars` cost or bring in XLM right now. While it asks, both are empty. */
export function useQuote(isBuy: boolean, dollars: bigint | null, attempt = 0) {
  const { price, realPrice } = useAccount();
  const [quote, setQuote] = useState<Quote | null>(null);
  /** Why there is none. */
  const [refusal, setRefusal] = useState("");
  useEffect(() => {
    setQuote(null);
    setRefusal("");
    if (!dollars) return;
    let isStale = false;
    const ask = () =>
      readQuote(isBuy, dollars, price, realPrice).then(
        (next) => isStale || setQuote(next),
        (error: Error) => isStale || setRefusal(error.message),
      );
    const timer = setTimeout(ask, 250); // They may still be typing.
    return () => {
      isStale = true;
      clearTimeout(timer);
    };
  }, [isBuy, dollars, price, realPrice, attempt]);
  return { quote, refusal };
}
