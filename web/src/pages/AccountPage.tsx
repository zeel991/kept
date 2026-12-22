import { ArrowUpRight } from "@phosphor-icons/react";
import { useAccount } from "../account";
import { addresses } from "../lib/chain";
import * as format from "../lib/format";
import { Amount, Coin, Line } from "../parts/bits";
import { Practice } from "../parts/Practice";

const CONTRACTS = [
  ["Opens payments", addresses.desk],
  ["Reads signed emails", addresses.mail],
  ["Lends the dollars (Blend)", addresses.pool],
  ["Knows the price (Reflector)", addresses.reflector],
];

export function AccountPage() {
  const { address, balances, price } = useAccount();
  return (
    <main className="page tab">
      <h1>Account</h1>
      <div className="panel">
        <Line
          icon={<Coin of="xlm" />}
          title={format.xlm(balances.xlm, 2)}
          detail="Free to use"
          end={<Amount value={format.worth(balances.xlm, price)} />}
        />
        <Line icon={<Coin of="dollars" />} title={format.dollars(balances.dollars)} detail="USDC on Stellar's test network" />
      </div>
      <div className="narrow-only">
        <Practice />
      </div>
      <section>
        <h2>On the test network</h2>
        <a href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noreferrer">
          <Line icon={null} title="This practice account" detail={format.short(address)} end={<ArrowUpRight />} />
        </a>
        {CONTRACTS.map(([what, id]) => (
          <a key={id} href={format.contractUrl(id)} target="_blank" rel="noreferrer">
            <Line icon={null} title={what} detail={format.short(id)} end={<ArrowUpRight />} />
          </a>
        ))}
      </section>
      <p className="small">The key of this account is kept in this browser only. Nothing here has any value.</p>
    </main>
  );
}
