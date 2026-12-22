// The one picture in this app: today's price, and the two prices at which XLM is sold.

import type { CSSProperties } from "react";
import * as format from "./lib/format";

/** Prices, as percentages of the real price of XLM. */
export interface Marks {
  low: number;
  high: number;
  now: number;
}

const [FROM, TO] = [30, 200];
const place = (percent: number) => ((percent - FROM) / (TO - FROM)) * 100;
const clamp = (value: number, from: number, to: number) => Math.min(Math.max(value, from), to);

export function PriceScale({ marks, realPrice, onLimits, onNow }: {
  marks: Marks;
  realPrice: bigint;
  onLimits?: (limits: Omit<Marks, "now">) => void;
  /** Only in practice: moves today's price. `isDone` is true when the person lets go. */
  onNow?: (now: number, isDone: boolean) => void;
}) {
  const { low, high, now } = marks;
  const label = (percent: number) => format.price((realPrice * BigInt(percent)) / 100n);
  const style = { "--low": place(low), "--high": place(high), "--now": clamp(place(now), 0, 100) } as CSSProperties;
  const slider = (name: string, mark: keyof Marks, title: string, change?: (value: number) => void) => (
    <input
      type="range"
      className={name}
      min={FROM}
      max={TO}
      value={marks[mark]}
      disabled={!change}
      aria-label={title}
      aria-valuetext={label(marks[mark])}
      onChange={(event) => change?.(Number(event.target.value))}
      onPointerUp={mark === "now" ? () => onNow?.(now, true) : undefined}
      onKeyUp={mark === "now" ? () => onNow?.(now, true) : undefined}
    />
  );
  return (
    <div className="scale" style={style}>
      <output className="now-label">
        XLM is at <b>{label(now)}</b>
      </output>
      <div className="track">
        <i className="kept" />
        {slider("limit", "low", "Sell if XLM falls to", onLimits && ((value) => onLimits({ low: clamp(value, FROM, Math.min(now, 98) - 2), high })))}
        {slider("limit", "high", "Sell if XLM rises to", onLimits && ((value) => onLimits({ low, high: clamp(value, Math.max(now, 102) + 2, TO) })))}
        {slider("now", "now", "Practice price of XLM", onNow && ((value) => onNow(value, false)))}
      </div>
      <div className="limit-labels" aria-hidden="true">
        <span>{label(low)}</span>
        <span>{label(high)}</span>
      </div>
    </div>
  );
}
