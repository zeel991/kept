import { useAccount } from "../account";
import * as format from "../lib/format";
import { useTrades } from "../lib/trades";
import { Coin, Line } from "../parts/bits";
import { Done } from "../parts/Done";
import { Gain, rateOf } from "../parts/TradeLine";
import { MissingPage } from "./MissingPage";

export function TradedPage({ hash }: { hash: string }) {
  const { balances, lending } = useAccount();
  const { trades, cost } = useTrades();
  const trade = trades.find((one) => one.hash === hash);
  if (!trade) return <MissingPage />;
  const { isBuy, xlm, dollars, profit } = trade;
  const dollarsText = format.dollars(BigInt(dollars));
  return (
    <Done
      amount={isBuy ? format.xlm(BigInt(xlm)) : dollarsText}
      title={isBuy ? `Bought for ${dollarsText}` : `Sold ${format.xlm(BigInt(xlm))}`}
      transaction={trade}
      slip={
        <>
          <Line
            icon={<Coin of={isBuy ? "xlm" : "dollars"} size={44} />}
            title={`You have ${isBuy ? format.xlm(balances.xlm) : format.dollars(balances.dollars)}`}
            detail={isBuy ? `${trade.place} asked ${format.rate(rateOf(trade))}` : "Ready to pay someone with"}
          />
          {profit !== null && (
            <Line
              icon={<Coin of="xlm" size={44} />}
              title={
                <>
                  <Gain value={BigInt(profit)} /> {BigInt(profit) < 0n ? "loss" : "profit"} taken
                </>
              }
              detail={`Cost ${format.rate(BigInt(cost!))}, ${trade.place} paid ${format.rate(rateOf(trade))}`}
            />
          )}
        </>
      }
    >
      <a className="button light" href={isBuy ? "#/pay" : "#/pay?from=dollars"}>
        {isBuy ? "Pay from it" : "Pay someone with it"}
      </a>
      {!isBuy && (
        <a className="button bare" href="#/earn">
          Earn {(lending.earns * 100).toFixed(0)}% until then
        </a>
      )}
      <a className="button bare" href="#/trade">
        Done
      </a>
    </Done>
  );
}
