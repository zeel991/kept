// Accounts and dollars for trying the app on the test network. Nothing here has any value.

import { Asset, BASE_FEE, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { addresses, borrowFor, giveXlm, NETWORK, ONE, server, takePracticeDollars } from "./chain";
import { isPoolFull, isRunOut } from "./explain";

/** The issuer of the test dollars that Blend lends on the test network. */
const DOLLARS = new Asset("USDC", "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56");

/** A new account with 10,000 test XLM, ready to receive dollars. */
export async function newAccount(): Promise<Keypair> {
  const account = Keypair.random();
  await server.fundAddress(account.publicKey());
  await acceptDollars(account);
  return account;
}

/** On Stellar, an account has to accept a token before anyone can send it. */
async function acceptDollars(account: Keypair) {
  const source = await server.getAccount(account.publicKey());
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK })
    .addOperation(Operation.changeTrust({ asset: DOLLARS }))
    .setTimeout(60)
    .build();
  transaction.sign(account);
  const { hash } = await server.sendTransaction(transaction);
  const done = await server.pollTransaction(hash);
  if (done.status !== "SUCCESS") throw new Error("The test network didn't accept the new account.");
}

/** Gives `to` test dollars. If the practice contract has run out, a throwaway account borrows them. */
export async function giveDollars(to: string, amount: bigint) {
  const giver = Keypair.random();
  await server.fundAddress(giver.publicKey());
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
    const [borrower, giver] = [Keypair.random(), Keypair.random()];
    await Promise.all([borrower, giver].map((account) => server.fundAddress(account.publicKey())));
    await borrowFor(addresses.market, 600n * ONE, 9_000n * ONE, borrower);
    await giveXlm(addresses.market, 9_000n * ONE, giver);
    return swap();
  }
}

/** Opens a trade. If our pool can't cover it, a throwaway account adds borrowed dollars to the pool first. */
export async function withFullPool<T>(open: () => Promise<T>): Promise<T> {
  try {
    return await open();
  } catch (error) {
    if (!isPoolFull(error)) throw error;
    const borrower = Keypair.random();
    await server.fundAddress(borrower.publicKey());
    await borrowFor(addresses.trading, 600n * ONE, 9_000n * ONE, borrower);
    return open();
  }
}

/** Someone with dollars, who can settle a loan or take back a payment. */
export async function newHelper(dollars: bigint): Promise<Keypair> {
  const helper = await newAccount();
  await giveDollars(helper.publicKey(), dollars);
  return helper;
}
