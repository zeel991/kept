import { useAccount } from "../account";
import * as format from "../lib/format";
import { useTrades } from "../lib/trades";
import { profitOf, useFollows, type Follow } from "../lib/follows";
import { marketOf } from "../lib/trading";
import { Coin, Line } from "../parts/bits";
import { sideOf } from "../parts/FollowLine";
import { MarketIcon } from "../parts/MarketIcon";
import { Done } from "../parts/Done";
import { NextStep } from "../parts/Guide";
import { Gain, rateOf } from "../parts/TradeLine";
import { MissingPage } from "./MissingPage";

export function TradedPage({ hash }: { hash: string }) {
  const { balances, lending } = useAccount();
  const { trades, cost } = useTrades();
  const follow = useFollows().find((one) => one.hash === hash);
  const trade = trades.find((one) => one.hash === hash);
  if (follow) return <FollowedPage follow={follow} />;
  if (!trade) return <MissingPage text="This trade isn't in this browser." />;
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
      <a className="button bare" href="#/trade/XLM">
        Done
      </a>
    </Done>
  );
}

/** The same for a trade that follows a price. */
function FollowedPage({ follow }: { follow: Follow }) {
  const { balances } = useAccount();
  const { market, isUp, dollars, brought, number } = follow;
  const profit = profitOf(follow);
  const putIn = format.dollars(BigInt(dollars));
  const { name, fee } = marketOf(market)!;
  return (
    <Done
      amount={profit === null ? putIn : format.dollars(BigInt(brought!))}
      title={profit === null ? `${name} goes ${isUp ? "up" : "down"}` : "Back in your account"}
      transaction={follow}
      slip={
        profit === null ? (
          <Line
            icon={<MarketIcon symbol={market} />}
            title={sideOf(market, isUp)}
            detail={`For up to a week. ${fee}% fee included`}
          />
        ) : (
          <>
            <Line
              icon={<MarketIcon symbol={market} />}
              title={
                <>
                  <Gain value={profit} /> {profit < 0n ? "loss" : "profit"}
                </>
              }
              detail={`${sideOf(market, isUp)}. You had put in ${putIn}`}
            />
            <Line
              icon={<Coin of="dollars" size={44} />}
              title={`You have ${format.dollars(balances.dollars)}`}
              detail="Ready to pay someone with"
            />
          </>
        )
      }
    >
      <NextStep after={profit === null ? 1 : -1}>
        <a className="button light" href={profit === null ? `#/pay?from=trade-${number}` : "#/pay?from=dollars"}>
          {profit === null ? "Pay from this trade" : "Pay someone with it"}
        </a>
      </NextStep>
      {profit === null && (
        <a className="button bare" href={`#/position/${number}`}>
          Watch it
        </a>
      )}
      <a className="button bare" href="#/trade">
        Done
      </a>
    </Done>
  );
}
