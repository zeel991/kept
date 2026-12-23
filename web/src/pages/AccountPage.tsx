import { ArrowUpRight, CaretRight } from "@phosphor-icons/react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { addresses, isPractice, network, practice } from "../lib/network";
import { connected, switchTo } from "../lib/wallet";
import { Amount, Coin, Line } from "../parts/bits";
import { ConnectWallet } from "../parts/ConnectWallet";

const CONTRACTS = [
  ["Opens payments", addresses.desk],
  [`Sells XLM (${network.exchange})`, addresses.seller],
  ["Checks signed emails", addresses.mail],
  ...(isPractice
    ? [
        ["Our own markets", practice.trading],
        ["Swaps XLM and dollars, for practice", practice.market],
      ]
    : []),
  ["Lends the dollars (Blend)", addresses.pool],
  ["Knows the price (Reflector)", addresses.reflector],
];

export function AccountPage() {
  const { address, balances, price, earning, lending } = useAccount();
  const rate = (lending.earns * 100).toFixed(0);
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
        <a href="#/earn">
          <Line
            icon={<Coin of="dollars" />}
            title={format.dollars(balances.dollars + earning)}
            detail={
              earning
                ? `${format.dollars(earning)} of it earns ${rate}% a year`
                : `${isPractice ? "Test dollars. They" : "They"} can earn ${rate}% a year`
            }
            end={<CaretRight />}
          />
        </a>
      </div>
      <section>
        <h2>{connected ? `Your ${connected.name} wallet` : "Use your own wallet"}</h2>
        {connected ? (
          <button className="wide" onClick={() => switchTo(null)}>
            <Line
              icon={null}
              title="Disconnect"
              detail={isPractice ? "Back to the practice account of this browser" : "What you own stays in your wallet"}
            />
          </button>
        ) : (
          <ConnectWallet />
        )}
      </section>
      <section>
        <h2>On {network.name}</h2>
        <a href={`${network.explorer}/account/${address}`} target="_blank" rel="noreferrer">
          <Line
            icon={null}
            title={connected ? "Your account" : "This practice account"}
            detail={format.short(address)}
            end={<ArrowUpRight />}
          />
        </a>
        <details>
          <summary>The contracts behind Pata</summary>
          <div>
            {CONTRACTS.map(([what, id]) => (
              <a key={id} href={format.contractUrl(id)} target="_blank" rel="noreferrer">
                <Line icon={null} title={what} detail={format.short(id)} end={<ArrowUpRight />} />
              </a>
            ))}
          </div>
        </details>
      </section>
      <p className="small">
        {connected
          ? "The key of this account never leaves your wallet."
          : "The key of this account is kept in this browser only."}
        {isPractice && " Nothing here has any value."}
      </p>
    </main>
  );
}
