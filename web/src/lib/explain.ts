// Says in plain words why something didn't work, and what to do about it.

import { WalletError } from "./wallet";

const PAYMENT_ERRORS: Record<number, string> = {
  2: "The time to collect has already passed.",
  3: "The low price has to be under today's price, and the high price over it.",
  4: "That isn't enough XLM to cover the payment at the low price.",
  5: "There is no recent XLM price. Try again in a few minutes.",
  6: "This loan is already paid off.",
  7: "XLM hasn't reached either price yet.",
  8: "These dollars have already been collected or taken back.",
  9: "They still have time to collect.",
  10: "The subject of that email isn't the one shown here.",
  11: "That email isn't from the address that this payment is for.",
  12: "This payment also needs an email from X.",
  13: "That email from X is for another handle, or X sent it before this payment was made.",
  14: "The interest grew past what was set apart for it. Try again.",
  15: "This payment is over.",
};

const MOVED = "The price moved while you were deciding. Look at the new one and try again.";
const MARKET_ERRORS: Record<number, string> = {
  1: "One trade can be up to $500.",
  2: MOVED,
  507: MOVED,
  508: MOVED,
  3: "There is no recent XLM price. Try again in a few minutes.",
  4: "The practice market has run out. Try a smaller amount.",
};

const TRADING_ERRORS: Record<number, string> = {
  2: "That amount is more than this trade allows.",
  3: MOVED,
  4: "There is no recent price for this. Try again in a few minutes.",
  5: "Our pool can't promise to pay a trade of this size right now. Try a smaller one.",
  6: "You have 12 trades open, which is the most. Close one first.",
  7: "This trade is already closed.",
};

const hasCode = (error: unknown, code: number) =>
  String(error instanceof Error ? error.message : error).includes(`Contract, #${code})`);
/** Whether the practice market had too little of what someone wanted. */
export const isRunOut = (error: unknown) => hasCode(error, 4);
/** Whether our pool couldn't promise to pay one more trade. */
export const isPoolFull = (error: unknown) => hasCode(error, 5);

/** Which contract was asked. Their error numbers overlap. */
export type Asked = "payment" | "market" | "trading";
const ERRORS = { payment: PAYMENT_ERRORS, market: { ...PAYMENT_ERRORS, ...MARKET_ERRORS }, trading: TRADING_ERRORS };

export function explain(error: unknown, asked: Asked = "payment"): string {
  const text = error instanceof Error ? error.message : JSON.stringify(error);
  console.error(error);
  if (error instanceof WalletError) return text;
  // These come from the token contract, whose error numbers overlap with ours.
  if (/trustline entry is missing/i.test(text)) {
    return "That account can't receive dollars yet. Its owner has to accept USDC first.";
  }
  if (/balance is not sufficient|resulting balance/i.test(text)) return "There isn't enough in the account for this.";
  const code = text.match(/Error\(Contract, #(\d+)\)/)?.[1];
  // Someone else can trade in the seconds between the quote and the trade.
  if (asked !== "payment" && text.includes("failed on the network")) return MOVED;
  if (code && ERRORS[asked][Number(code)]) return ERRORS[asked][Number(code)];
  if (/InvalidAction|HostError|Simulation/i.test(text))
    return "The network turned this down, most likely because the price just moved. Try again.";
  if (/maximum uint32|InsufficientFee/i.test(text)) {
    return "Storing this payment costs too much on the network right now. Try again later.";
  }
  if (/queue full|retry later/i.test(text)) return "The network is busy. Try again in a moment.";
  if (text.includes("failed on the network") || /tx_bad_seq|TRY_AGAIN_LATER/.test(text)) {
    return "Something else got in first, so nothing was sent. Try again.";
  }
  if (/fetch|network|timeout/i.test(text)) return "The network didn't answer. Check your connection and try again.";
  return text;
}
