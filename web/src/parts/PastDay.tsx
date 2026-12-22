// The real price of XLM through the past day, with the two prices that sell.

import { useEffect, useState } from "react";
import { readPastDay, type Limits } from "../lib/chain";
import * as format from "../lib/format";

const [WIDTH, HEIGHT] = [350, 190];
let pastDay: Promise<bigint[]> | undefined;

export function PastDay({ limits, price }: { limits: Limits; price: bigint }) {
  const [prices, setPrices] = useState<bigint[] | null>(null);
  useEffect(() => {
    pastDay ??= readPastDay(24);
    pastDay.then(setPrices, () => (pastDay = undefined));
  }, []);

  const points = [...(prices ?? []), price].map(Number);
  const [from, to] = [Math.min(...points, Number(limits.low)) * 0.96, Math.max(...points, Number(limits.high)) * 1.03];
  const y = (value: number | bigint) => HEIGHT - ((Number(value) - from) / (to - from)) * HEIGHT;
  const x = (index: number) => (index / Math.max(points.length - 1, 1)) * (WIDTH - 40);
  const line = points.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  const last = points.length - 1;
  const change = prices?.length ? (Number(price) / Number(prices[0]) - 1) * 100 : null;
  return (
    <figure className="chart">
      <div>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`XLM is at ${format.price(price)}`}>
          <defs>
            <linearGradient id="fade" x2="0" y2="1">
              <stop stopColor="#0a4a37" stopOpacity="0.16" />
              <stop offset="1" stopColor="#0a4a37" stopOpacity="0" />
            </linearGradient>
          </defs>
          {prices && (
            <>
              <path d={`${line}L${x(last)} ${HEIGHT}L0 ${HEIGHT}Z`} fill="url(#fade)" />
              <path d={line} fill="none" stroke="#0a4a37" strokeWidth="2" strokeLinejoin="round" />
            </>
          )}
          <path
            d={`M0 ${y(limits.high)}H${WIDTH}M0 ${y(limits.low)}H${WIDTH}`}
            stroke="#c39a55"
            strokeWidth="1.2"
            strokeDasharray="3 4"
          />
          <circle cx={x(last)} cy={y(price)} r="5.5" fill="#0a4a37" stroke="#fff" strokeWidth="2.5" />
        </svg>
        <span style={{ top: `${(y(limits.high) / HEIGHT) * 100}%` }}>Sells at {format.price(limits.high)}</span>
        <span style={{ top: `${(y(limits.low) / HEIGHT) * 100}%` }}>Sells at {format.price(limits.low)}</span>
      </div>
      <figcaption>
        XLM is at <b>{format.price(price)}</b>
        {change !== null && `, ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(1)}% since yesterday`}
      </figcaption>
    </figure>
  );
}
