// Accounts and dollars for trying the app on the test network. Nothing here has any value.

import { Keypair } from "@stellar/stellar-sdk";
import { acceptDollars, borrowFor, giveXlm, ONE, server, takePracticeDollars } from "./chain";
import { isPoolFull, isRunOut } from "./explain";
import { practice } from "./network";

/** A new account with 10,000 test XLM, ready to receive dollars. */
export async function newAccount(): Promise<Keypair> {
  const account = await newCaller();
  await acceptDollars(account);
  return account;
}

/** Gives `to` test dollars. If the practice contract has run out, a throwaway account borrows them. */
export async function giveDollars(to: string, amount: bigint) {
  const giver = await newCaller();
  try {
    await takePracticeDollars(to, amount, giver);
  } catch {
    await borrowFor(to, amount, 9_000n * ONE, giver);
  }
}

/** Runs a swap. If the practice market can't cover it, a throwaway account fills it up first. */
export async function withFullMarket<T>(swap: () => Promise<T>): Promise<T> {
  try {
    return await swap();
  } catch (error) {
    if (!isRunOut(error)) throw error;
    const [borrower, giver] = await Promise.all([newCaller(), newCaller()]);
    await borrowFor(practice.market, 600n * ONE, 9_000n * ONE, borrower);
    await giveXlm(practice.market, 9_000n * ONE, giver);
    return swap();
  }
}

/** Opens a trade. If our pool can't cover it, a throwaway account adds borrowed dollars to the pool first. */
export async function withFullPool<T>(open: () => Promise<T>): Promise<T> {
  try {
    return await open();
  } catch (error) {
    if (!isPoolFull(error)) throw error;
    const borrower = await newCaller();
    await borrowFor(practice.trading, 600n * ONE, 9_000n * ONE, borrower);
    return open();
  }
}

/** Someone who only sends a transaction, so that nobody's wallet has to ask. */
export async function newCaller(): Promise<Keypair> {
  const caller = Keypair.random();
  await server.fundAddress(caller.publicKey());
  return caller;
}

/** Someone with dollars, who can settle a loan or take back a payment. */
export async function newHelper(dollars: bigint): Promise<Keypair> {
  const helper = await newAccount();
  await giveDollars(helper.publicKey(), dollars);
  return helper;
}
