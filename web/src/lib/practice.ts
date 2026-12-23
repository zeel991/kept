// Accounts and dollars for trying the app on the test network. Nothing here has any value.

import { Keypair } from "@stellar/stellar-sdk";
import { acceptDollars, borrowFor, FailedOnNetwork, giveXlm, inTurn, ONE, server, takePracticeDollars } from "./chain";
import { isPoolFull, isRunOut } from "./explain";
import { practice } from "./network";

/** A new account with 10,000 test XLM, ready to receive dollars. */
export async function newAccount(): Promise<Keypair> {
  const account = await newCaller();
  await acceptDollars(account);
  return account;
}

/** Set until this browser's account can hold dollars. */
const UNREADY = "pata.unready";

/**
 * A new account for this browser, as soon as it exists. It gets ready to receive dollars while its owner looks around.
 * Everything that it sends after that waits for its turn, so nothing can come too early.
 */
export async function openPracticeAccount(): Promise<Keypair> {
  const account = await newCaller();
  localStorage.setItem(UNREADY, "yes");
  makeReady(account);
  return account;
}

/** Also ends what a page began that was closed too soon. */
export function makeReady(account: Keypair) {
  if (!localStorage.getItem(UNREADY)) return;
  const accept = async () => {
    for (let triesLeft = 3; localStorage.getItem(UNREADY); triesLeft--) {
      try {
        await acceptDollars(account);
        localStorage.removeItem(UNREADY);
      } catch (error) {
        if (!triesLeft) throw error;
        await new Promise((done) => setTimeout(done, 1_500));
      }
    }
  };
  // One tab at a time. The next one then finds that it is done.
  inTurn(() => (navigator.locks ? navigator.locks.request(UNREADY, accept) : accept())).catch((error) => console.warn(error));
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

/**
 * Someone else may have changed the market between a transaction's trial run and the real one. The network then undoes
 * all of it, so nothing has moved, and it is safe to try again.
 */
async function twice<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof FailedOnNetwork)) throw error;
    return work();
  }
}

/** Runs a swap. If the practice market can't cover it, a throwaway account fills it up first. */
export async function withFullMarket<T>(swap: () => Promise<T>): Promise<T> {
  try {
    return await twice(swap);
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
    return await twice(open);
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
