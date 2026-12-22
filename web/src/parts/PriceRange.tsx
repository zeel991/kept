// Where XLM stands between the two prices that would sell it.

import type { CSSProperties } from "react";
import type { Limits } from "../lib/chain";
import * as format from "../lib/format";

const place = (value: bigint, from: bigint, to: bigint) =>
  Math.min(Math.max(Number(((value - from) * 1000n) / (to - from)) / 10, 0), 100);

export function PriceRange({
  limits,
  price,
  labels = ["Sells at", "Sells at"],
}: {
  limits: Limits;
  price: bigint;
  labels?: [string, string];
}) {
  const at = place(price, limits.low, limits.high);
  return (
    <div className="range" style={{ "--at": `${at}%` } as CSSProperties}>
      <div className="track">
        <i />
      </div>
      <div className="labels">
        <span>
          {labels[0]} {format.price(limits.low)}
        </span>
        {at > 26 && at < 72 && <b>{format.price(price)}</b>}
        <span>
          {labels[1]} {format.price(limits.high)}
        </span>
      </div>
    </div>
  );
}

/** Both prices as sliders. They go by percentages of today's price, and can't cross it. */
export function PriceSliders({
  limits,
  price,
  onChange,
}: {
  limits: Limits;
  price: bigint;
  onChange: (limits: Limits) => void;
}) {
  const slider = (label: string, mark: keyof Limits, min: number, max: number) => {
    const percent = Math.round(Number((limits[mark] * 1000n) / price) / 10);
    return (
      <label className="slider">
        <span>{label}</span>
        <b>{format.price(limits[mark])}</b>
        <input
          type="range"
          min={min}
          max={max}
          value={Math.min(Math.max(percent, min), max)}
          style={{ "--fill": `${((percent - min) / (max - min)) * 100}%` } as CSSProperties}
          aria-valuetext={format.price(limits[mark])}
          onChange={(event) => onChange({ ...limits, [mark]: (price * BigInt(event.target.value)) / 100n })}
        />
      </label>
    );
  };
  return (
    <div className="sliders">
      {slider("If XLM falls to", "low", 40, 95)}
      {slider("If XLM rises to", "high", 105, 300)}
    </div>
  );
}
