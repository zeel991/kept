// The green screen after something worked.

import { Check, ShareNetwork, X } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import * as format from "../lib/format";
import { useShare } from "./useShare";

const RINGS = 15;

export function Done({
  amount,
  title,
  transaction: { hash, time },
  slip,
  children,
}: {
  amount: string;
  title: string;
  transaction: { hash: string; time: number };
  slip: ReactNode;
  /** The buttons. */
  children: ReactNode;
}) {
  const share = useShare();
  const url = format.transactionUrl(hash);
  return (
    <main className="finished">
      <svg className="rings" viewBox="0 0 540 540" aria-hidden="true">
        {Array.from({ length: RINGS }, (_, i) => (
          <circle
            key={i}
            cx="270"
            cy="270"
            r={68 + i * 14}
            strokeOpacity={0.3 * (1 - i / RINGS) ** 1.3}
            style={{ animationDelay: `${120 + i * 45}ms` }}
          />
        ))}
      </svg>
      <header>
        <a className="round" href="#/" aria-label="Close">
          <X />
        </a>
        <button className="round" aria-label="Share the receipt" onClick={() => share.run(url, "Receipt")}>
          <ShareNetwork />
        </button>
      </header>
      <div className="tick">
        <Check />
      </div>
      <h1>{amount}</h1>
      <h2>{title}</h2>
      <a className="when" href={url} target="_blank" rel="noreferrer">
        {format.date(time)}, {format.time(time)}. <u>See it on Stellar</u>
      </a>
      <div className="slip">{slip}</div>
      <footer>{children}</footer>
    </main>
  );
}
