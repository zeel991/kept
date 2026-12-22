import { ONE } from "../lib/chain";
import * as format from "../lib/format";
import type { Trade } from "../lib/trades";
import { Amount, Coin, Line } from "./bits";

/** Green for more and red for less, unless it rounds to nothing. */
export const Gain = ({ value, children = format.gain(value) }: { value: bigint; children?: string }) => (
  <span className={/^\d|^\$/.test(children) ? undefined : value < 0n ? "down" : "up"}>{children}</span>
);

export const tradeName = ({ isBuy, xlm }: Trade) => `${isBuy ? "Bought" : "Sold"} ${format.xlm(BigInt(xlm))}`;

/** One trade in a list. */
export const TradeLine = ({ trade }: { trade: Trade }) => (
  <a href={format.transactionUrl(trade.hash)} target="_blank" rel="noreferrer">
    <Line
      icon={<Coin of="xlm" size={44} />}
      title={tradeName(trade)}
      detail={`${format.day(trade.time)}, ${format.time(trade.time)}, ${trade.place}`}
      end={
        <Amount
          value={format.dollars(BigInt(trade.dollars))}
          detail={trade.profit === null ? `at ${format.rate(rateOf(trade))}` : <Gain value={BigInt(trade.profit)} />}
        />
      }
    />
  </a>
);

/** Dollars for one XLM, with the fee. */
export const rateOf = ({ xlm, dollars }: Trade) => (BigInt(dollars) * ONE) / BigInt(xlm);
