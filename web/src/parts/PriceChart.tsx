// A real price through the past day, up to the price that this account sees now.

import type { PointerEvent } from "react";
import { useAccount } from "../account";
import * as format from "../lib/format";

const [WIDTH, HEIGHT] = [350, 190];

/** XLM's prices, with the 7 decimals that its payments use. */
export const usePastDay = (): bigint[] | null => useAccount().board.XLM?.past.map((price) => price / 10n ** 7n) ?? null;

export interface Mark {
  price: bigint;
  label: string;
  /** Gold is for prices that sell. What the XLM cost is no such price. */
  isCost?: boolean;
}

/** `onPick` gets the point under a finger or a mouse, and `null` when it leaves. */
export function PriceChart({
  past,
  price,
  marks,
  picked = null,
  onPick,
  name = "XLM",
  show = (price, isCost) => (isCost ? format.rate : format.price)(price),
}: {
  past: bigint[] | null;
  price: bigint;
  marks: Mark[];
  picked?: number | null;
  onPick?: (index: number | null) => void;
  name?: string;
  show?: (price: bigint, isCost?: boolean) => string;
}) {
  const points = [...(past ?? []), price].map(Number);
  const values = [...points, ...marks.map((mark) => Number(mark.price))];
  const [lowest, highest] = [Math.min(...values), Math.max(...values)];
  const margin = Math.max(highest - lowest, Number(price) / 50) * 0.12;
  const [from, to] = [lowest - margin, highest + margin];
  const y = (value: number | bigint) => HEIGHT - ((Number(value) - from) / (to - from)) * HEIGHT;
  const last = points.length - 1;
  const step = (WIDTH - (onPick ? 8 : 40)) / Math.max(last, 1);
  const x = (index: number) => (last ? index * step : WIDTH - 8);
  const line = points.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  const at = picked ?? last;

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const index = Math.round((((event.clientX - left) / width) * WIDTH) / step);
    onPick?.(Math.min(Math.max(index, 0), last));
  };
  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${name} is at ${show(price)}`}
        {...(onPick && { onPointerDown: pick, onPointerMove: pick, onPointerLeave: () => onPick(null) })}
      >
        <defs>
          <linearGradient id="fade" x2="0" y2="1">
            <stop stopColor="#0a4a37" stopOpacity="0.16" />
            <stop offset="1" stopColor="#0a4a37" stopOpacity="0" />
          </linearGradient>
        </defs>
        {past && (
          <>
            <path d={`${line}L${x(last)} ${HEIGHT}L0 ${HEIGHT}Z`} fill="url(#fade)" className="shade" />
            <path
              className="trace"
              pathLength={1}
              d={line}
              fill="none"
              stroke="#0a4a37"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </>
        )}
        {marks.map((mark) => (
          <path
            key={mark.label}
            d={`M0 ${y(mark.price)}H${WIDTH}`}
            stroke={mark.isCost ? "#8d9a94" : "#c39a55"}
            strokeWidth="1.2"
            strokeDasharray="3 4"
          />
        ))}
        {picked !== null && <path d={`M${x(at)} 0V${HEIGHT}`} stroke="#8d9a94" />}
        <circle className="end" cx={x(at)} cy={y(points[at])} r="5.5" fill="#0a4a37" stroke="#fff" strokeWidth="2.5" />
      </svg>
      {marks.map(({ label, isCost, price }) => (
        <span
          key={label}
          className={isCost ? `cost ${y(points[0]) < y(price) && y(price) < HEIGHT - 36 ? "under" : "over"}` : undefined}
          style={{ top: `${(y(price) / HEIGHT) * 100}%` }}
        >
          {label} {show(price, isCost)}
        </span>
      ))}
      {past && past.length > 1 && !marks.some(({ isCost }) => !isCost) && (
        <p className="axis" aria-hidden="true">
          24 hours ago<i>Now</i>
        </p>
      )}
    </div>
  );
}
