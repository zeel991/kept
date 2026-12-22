// Stands in for the Freighter extension: it answers the same messages, with a new account of the test
// network. The app can't tell the difference, so this tests all of it but Freighter's own window.

import { Asset, BASE_FEE, Keypair, Networks, Operation, rpc, TransactionBuilder } from "@stellar/stellar-sdk";
import type { Page } from "@playwright/test";

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const DOLLARS = new Asset("USDC", "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56");

/** Someone who can be paid. */
export async function newShop(): Promise<string> {
  const shop = Keypair.random();
  await server.fundAddress(shop.publicKey());
  const transaction = new TransactionBuilder(await server.getAccount(shop.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: DOLLARS }))
    .setTimeout(60)
    .build();
  transaction.sign(shop);
  const { hash } = await server.sendTransaction(transaction);
  const { status } = await server.pollTransaction(hash);
  if (status !== "SUCCESS") throw new Error(`The shop didn't open: ${status}`);
  return shop.publicKey();
}

export interface Stand {
  address: string;
  /** What its owner does next. */
  says: "yes" | "no";
  network: string;
  /** How often it was asked to sign. */
  asked: number;
}

/** Puts the stand-in into every page that opens after this. */
export async function addFreighter(page: Page): Promise<Stand> {
  const key = Keypair.random();
  const stand: Stand = { address: key.publicKey(), says: "yes", network: Networks.TESTNET, asked: 0 };
  await page.exposeFunction("freighterStandIn", (request: { type: string; transactionXdr: string }) => {
    switch (request.type) {
      case "REQUEST_ACCESS":
        return { publicKey: stand.address };
      case "REQUEST_NETWORK_DETAILS":
        return { networkDetails: { network: "", networkUrl: "", networkPassphrase: stand.network } };
      case "SUBMIT_TRANSACTION": {
        stand.asked++;
        if (stand.says === "no") return { apiError: { code: -4, message: "The user rejected this request." } };
        const transaction = TransactionBuilder.fromXDR(request.transactionXdr, Networks.TESTNET);
        transaction.sign(key);
        return { signedTransaction: transaction.toXDR(), signerAddress: stand.address };
      }
      default:
        throw new Error(`The stand-in doesn't know ${request.type}`);
    }
  });
  await page.addInitScript(() => {
    const own = window as unknown as { freighter: boolean; freighterStandIn: (request: unknown) => Promise<object> };
    own.freighter = true;
    addEventListener("message", async ({ data }) => {
      if (data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      const answer = await own.freighterStandIn(data);
      // The misspelled name is Freighter's own.
      postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: data.messageId, ...answer }, location.origin);
    });
  });
  return stand;
}
