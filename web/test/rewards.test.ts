import { Address, nativeToScVal, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { mayCountRewards } from "../src/lib/rewards";

const POOL = "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF";
const symbol = (name: string) => nativeToScVal(name, { type: "symbol" });
const entry = (key: xdr.ScVal) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(POOL).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const total = entry(xdr.ScVal.scvVec([symbol("EmisData"), nativeToScVal(6, { type: "u32" })]));
const settings = entry(symbol("Config"));
const reserve = entry(xdr.ScVal.scvVec([symbol("ResConfig"), new Address(POOL).toScVal()]));
const balance = entry(xdr.ScVal.scvVec([symbol("Positions"), new Address(POOL).toScVal()]));

test("a transaction may write Blend's rewards, even if its trial run only read them", () => {
  const data = new SorobanDataBuilder().setFootprint([settings, total, reserve], [balance]);
  mayCountRewards(data);
  expect(data.getReadOnly()).toEqual([settings, reserve]);
  expect(data.getReadWrite()).toEqual([balance, total]);
});

test("any other transaction stays as it is", () => {
  const data = new SorobanDataBuilder().setFootprint([settings], [balance, total]);
  mayCountRewards(data);
  expect(data.getReadOnly()).toEqual([settings]);
  expect(data.getReadWrite()).toEqual([balance, total]);
});
