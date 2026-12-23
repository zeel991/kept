import { CaretRight } from "@phosphor-icons/react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { isPractice } from "../lib/network";
import { Coin, Line } from "./bits";

/** The way to the page where dollars earn. */
export function EarnLine() {
  const { earning, lending } = useAccount();
  const rate = `${(lending.earns * 100).toFixed(0)}% a year${isPractice ? " here" : ""}`;
  return (
    <a href="#/earn">
      <Line
        icon={<Coin of="dollars" size={44} />}
        title={earning ? `${format.dollars(earning)} is earning` : "Earn on your dollars"}
        detail={earning ? `${rate}, until you pay with it` : `${rate}, and you can pay from it`}
        end={<CaretRight />}
      />
    </a>
  );
}
