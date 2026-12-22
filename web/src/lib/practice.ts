// Accounts and dollars for trying the app on the test network. Nothing here has any value.

import { Asset, BASE_FEE, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { borrowFor, NETWORK, ONE, server, takePracticeDollars } from "./chain";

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

/** Someone with dollars, who can settle a loan or take back a payment. */
export async function newHelper(dollars: bigint): Promise<Keypair> {
  const helper = await newAccount();
  await giveDollars(helper.publicKey(), dollars);
  return helper;
}
