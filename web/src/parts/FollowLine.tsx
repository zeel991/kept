import { useAccount } from "../account";
import { profitOf, type Follow } from "../lib/follows";
import * as format from "../lib/format";
import { marketOf, worthOf, type OpenTrade } from "../lib/trading";
import { Amount, Line } from "./bits";
import { MarketIcon } from "./MarketIcon";
import { Gain } from "./TradeLine";

export const sideOf = (market: string, isUp: boolean) => `${marketOf(market)!.name}, ${isUp ? "up" : "down"}`;

/** What a trade is worth right now. `null` when its market has no recent price. */
export function useWorth(trade: OpenTrade | undefined): bigint | null {
  const quote = useAccount().board[trade?.market ?? ""];
  return trade && quote ? worthOf(trade, quote.price) : null;
}

/** What all open trades are worth. One without a recent price counts as what was put in. */
export function useInTrades(): bigint {
  const { openTrades, board } = useAccount();
  return openTrades.reduce((sum, trade) => {
    const quote = board[trade.market];
    return sum + (quote ? worthOf(trade, quote.price) : trade.dollars);
  }, 0n);
}

/** An open trade in a list. */
export function FollowedTrade({ trade }: { trade: OpenTrade }) {
  const worth = useWorth(trade);
  return (
    <a href={`#/position/${trade.number}`}>
      <Line
        icon={<MarketIcon symbol={trade.market} />}
        title={sideOf(trade.market, trade.is_up)}
        detail={`${format.dollars(trade.dollars)} put in`}
        end={worth !== null && <Amount value={format.dollars(worth)} detail={<Gain value={worth - trade.dollars} />} />}
      />
    </a>
  );
}

const DONE = { opened: "Opened", closed: "Closed", paid: "Paid from it" };
export const followName = ({ what, market, isUp }: Follow) => `${DONE[what]}: ${sideOf(market, isUp)}`;

/** Something that happened to a trade, in a list of the past. */
export function FollowLine({ follow }: { follow: Follow }) {
  const profit = profitOf(follow);
  return (
    <a href={`#/${follow.what === "paid" ? "paid" : "traded"}/${follow.hash}`}>
      <Line
        icon={<MarketIcon symbol={follow.market} />}
        title={sideOf(follow.market, follow.isUp)}
        detail={`${format.day(follow.time)}, ${format.time(follow.time)}, ${DONE[follow.what].toLowerCase()}`}
        end={
          <Amount
            value={format.dollars(BigInt(follow.brought ?? follow.dollars))}
            detail={profit === null ? "put in" : <Gain value={profit} />}
          />
        }
      />
    </a>
  );
}
