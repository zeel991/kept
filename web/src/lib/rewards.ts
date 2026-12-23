import { scValToNative, type SorobanDataBuilder, type xdr } from "@stellar/stellar-sdk";

/** Where Blend's pool counts the BLND that it gives away, in all and for each person. */
const REWARDS = ["EmisData", "UserEmis"];

const isReward = (key: xdr.LedgerKey) => {
  if (key.type !== "contractData" || key.value.key.type !== "scvVec") return false;
  const [name] = scValToNative(key.value.key) as unknown[];
  return REWARDS.includes(name as string);
};

/**
 * Blend writes these counts once per ledger. If someone else has just used the pool, a trial run only
 * reads them, and the real run fails because it may not write. So the transaction always asks to write.
 */
export function mayCountRewards(data: SorobanDataBuilder) {
  const read = data.getReadOnly();
  const rewards = read.filter(isReward);
  if (!rewards.length) return;
  data.setFootprint(
    read.filter((key) => !rewards.includes(key)),
    [...data.getReadWrite(), ...rewards],
  );
}
