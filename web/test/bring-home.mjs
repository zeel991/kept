// Brings test USDC from Arc back to a Stellar account through Circle's CCTP, for the
// "pay another chain" workflow: Circle's faucet sends USDC on Arc reliably, and this moves most of
// it to the Stellar account that fills Pata's float. It burns on Arc with a hook naming the Stellar
// account, waits for Circle's signature, then has Circle's forwarder on Stellar mint and pass it on.
// node test/bring-home.mjs <arc key> <stellar secret> <amount in USDC>
import { createPublicClient, createWalletClient, defineChain, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { Contract, Keypair, Networks, StrKey, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";

const [arcKey, stellarSecret, dollars] = process.argv.slice(2);
const ARC = { id: 5042002, rpc: "https://rpc.testnet.arc.io", domain: 26 };
const ARC_USDC = "0x3600000000000000000000000000000000000000";
const MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
const STELLAR_DOMAIN = 27;
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));
const hex = (bytes) => `0x${Buffer.from(bytes).toString("hex")}`;

const stellar = Keypair.fromSecret(stellarSecret);
const amount = BigInt(Math.round(Number(dollars) * 1e6));
const forwarder = hex(StrKey.decodeContract(FORWARDER));
const recipient = Buffer.from(stellar.publicKey(), "utf8");
const hook = Buffer.alloc(32 + recipient.length);
hook.writeUInt32BE(0, 24);
hook.writeUInt32BE(recipient.length, 28);
recipient.copy(hook, 32);

const chain = defineChain({
  id: ARC.id,
  name: "Arc Testnet",
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  rpcUrls: { default: { http: [ARC.rpc] } },
});
const account = privateKeyToAccount(arcKey);
const reader = createPublicClient({ chain, transport: http() });
const wallet = createWalletClient({ account, chain, transport: http() });
const abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)",
]);
const approved = await wallet.writeContract({ address: ARC_USDC, abi, functionName: "approve", args: [MESSENGER, amount] });
await reader.waitForTransactionReceipt({ hash: approved });
const burnt = await wallet.writeContract({
  address: MESSENGER,
  abi,
  functionName: "depositForBurnWithHook",
  args: [amount, STELLAR_DOMAIN, forwarder, ARC_USDC, forwarder, 500n, 2000, hex(hook)],
});
const receipt = await reader.waitForTransactionReceipt({ hash: burnt });
if (receipt.status !== "success") throw new Error(`The burn on Arc failed: ${burnt}`);
console.log(`Burnt ${dollars} USDC on Arc for Stellar: https://explorer.testnet.arc.io/tx/${burnt}`);

let signed;
for (let tries = 0; signed?.status !== "complete" && tries < 120; tries++) {
  await wait(10);
  const response = await fetch(`https://iris-api-sandbox.circle.com/v2/messages/${ARC.domain}?transactionHash=${burnt}`);
  if (response.ok) signed = (await response.json()).messages?.[0];
}
if (signed?.status !== "complete") throw new Error("Circle did not sign the burn in time");
console.log("Circle signed it");

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const source = await server.getAccount(stellar.publicKey());
const bytes = (value) => xdr.ScVal.scvBytes(Buffer.from(value.replace(/^0x/, ""), "hex"));
const built = new TransactionBuilder(source, { fee: "1000000", networkPassphrase: Networks.TESTNET })
  .addOperation(new Contract(FORWARDER).call("mint_and_forward", bytes(signed.message), bytes(signed.attestation)))
  .setTimeout(120)
  .build();
const prepared = await server.prepareTransaction(built);
prepared.sign(stellar);
const sent = await server.sendTransaction(prepared);
if (sent.status === "ERROR") throw new Error(`Stellar refused the mint: ${JSON.stringify(sent.errorResult)}`);
let result = await server.getTransaction(sent.hash);
for (let tries = 0; result.status === "NOT_FOUND" && tries < 30; tries++) {
  await wait(2);
  result = await server.getTransaction(sent.hash);
}
if (result.status !== "SUCCESS") throw new Error(`The mint on Stellar failed: ${sent.hash}`);
console.log(`Minted on Stellar: https://stellar.expert/explorer/testnet/tx/${sent.hash}`);
