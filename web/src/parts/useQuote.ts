import { useEffect, useState } from "react";
import { useAccount } from "../account";
import { readQuote, type Quote } from "../lib/market";

/** What `dollars` cost or bring in XLM right now. `null` while it asks. */
export function useQuote(isBuy: boolean, dollars: bigint | null, attempt = 0): Quote | null {
  const { price, realPrice } = useAccount();
  const [quote, setQuote] = useState<Quote | null>(null);
  useEffect(() => {
    setQuote(null);
    if (!dollars) return;
    let isStale = false;
    const ask = () => readQuote(isBuy, dollars, price, realPrice).then((next) => isStale || setQuote(next));
    const timer = setTimeout(ask, 250); // They may still be typing.
    return () => {
      isStale = true;
      clearTimeout(timer);
    };
  }, [isBuy, dollars, price, realPrice, attempt]);
  return quote;
}
