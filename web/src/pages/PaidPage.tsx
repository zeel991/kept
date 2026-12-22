import { CaretRight, Check, EnvelopeSimple, ShareNetwork, X, XLogo } from "@phosphor-icons/react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { useHistory } from "../lib/history";
import { Coin, Line } from "../parts/bits";
import { useShare } from "../parts/useShare";
import { MissingPage } from "./MissingPage";

const RINGS = 15;

export function PaidPage({ id }: { id: string }) {
  const { payments, price } = useAccount();
  const entry = useHistory().find((one) => one.id === id && !one.isReceived);
  const share = useShare();
  if (!entry) return <MissingPage />;
  const person = format.readPerson(entry.person)!;
  const view = payments[id];
  const first = person.kind === "email" ? person.name.split(" ")[0] : person.name;
  const [{ hash, time }] = entry.events;
  return (
    <main className="paid">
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
        <button
          className="round"
          aria-label="Share the receipt"
          onClick={() => share.run(format.transactionUrl(hash), "Receipt")}
        >
          <ShareNetwork />
        </button>
      </header>
      <div className="tick">
        <Check />
      </div>
      <h1>{format.dollars(BigInt(entry.amount))}</h1>
      <h2>Paid to {person.name}</h2>
      <a className="when" href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
        {format.date(time)}, {format.time(time)}
      </a>
      <div className="slip">
        {view?.isWaiting && (
          <Line
            icon={<span className="avatar plain">{person.kind === "email" ? <EnvelopeSimple /> : <XLogo />}</span>}
            title={`Waiting for ${first}`}
            detail={`To collect by email until ${format.date(view.terms.expires)}`}
          />
        )}
        {entry.keptXlm && (
          <a href={`#/payment/${id}`}>
            <Line
              icon={<Coin of="xlm" size={44} />}
              title={`${format.xlm(BigInt(entry.keptXlm))} kept`}
              detail={`Still yours, worth ${format.worth(BigInt(entry.keptXlm), price)}`}
              end={<CaretRight />}
            />
          </a>
        )}
        {!entry.keptXlm && !view?.isWaiting && (
          <Line icon={<Coin of="dollars" size={44} />} title="They have it already" detail="Paid from your dollars" />
        )}
      </div>
      <footer>
        {view?.isWaiting && (
          <button
            className="button light"
            onClick={() => share.run(collectLink(id), `${format.dollars(BigInt(entry.amount))} is waiting for you`)}
          >
            {share.done || `Share the link with ${first}`}
          </button>
        )}
        <a className={view?.isWaiting ? "button bare" : "button light"} href="#/">
          Done
        </a>
      </footer>
    </main>
  );
}

export const collectLink = (id: string) => `${location.href.split("#")[0]}#/collect/${id}`;
