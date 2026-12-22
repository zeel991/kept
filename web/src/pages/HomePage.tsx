import {
  Bell,
  CaretRight,
  ChartLineUp,
  MagnifyingGlass,
  PaperPlaneTilt,
  QrCode,
  TrayArrowDown,
} from "@phosphor-icons/react";
import { useAccount, usePosition } from "../account";
import * as format from "../lib/format";
import { readHistory, useHistory } from "../lib/history";
import { ONE } from "../lib/chain";
import { hasInbox } from "../lib/inbox";
import { isPractice, network, NOTICE } from "../lib/network";
import { mostDollars } from "../lib/terms";
import { profitOn, useTrades } from "../lib/trades";
import { MARKETS } from "../lib/trading";
import { Amount, Avatar, Coin, Line } from "../parts/bits";
import { EarnLine } from "../parts/EarnLine";
import { EntryLine } from "../parts/EntryLine";
import { FollowedTrade } from "../parts/FollowLine";
import { Lines, Wordmark } from "../parts/Mark";
import { useSmooth } from "../parts/useSmooth";
import { PriceRange } from "../parts/PriceRange";
import { PracticeShop, STANDARD } from "./PayPage";

/** The people paid most recently, each once. */
export function recentPeople(): format.Person[] {
  const texts = new Set(
    readHistory()
      .filter((entry) => !entry.isReceived)
      .map((entry) => entry.person),
  );
  return [...texts].flatMap((text) => format.readPerson(text) ?? []);
}

export function HomePage() {
  const { balances, price, lending, payments, openTrades } = useAccount();
  const history = useHistory();
  const { trades } = useTrades();
  const people = recentPeople().slice(0, 5);
  const most = format.dollars(useSmooth(mostDollars(balances.xlm, (price * STANDARD.low) / 100n, lending.lends))).split(".");
  const { held, cost, loans } = usePosition();
  const profit = profitOn(held, (held * price) / ONE, cost);
  const first = loans[0];
  return (
    <>
      <div className="hero">
        <Lines x={332} y={150} />
        <header>
          <a className="round" href="#/account" aria-label="Account">
            Me
          </a>
          <Wordmark size={27} />
          <a className="round" href="#/activity" aria-label="Activity">
            <Bell />
          </a>
        </header>
        <p className="most">
          You can pay up to
          <strong>
            {most[0]}
            <span>.{most[1]}</span>
          </strong>
          <a href="#/trade/XLM">
            {format.xlm(held)} stays yours{format.gain(profit) !== "$0.00" && `, ${format.gain(profit)}`}
            <CaretRight />
          </a>
        </p>
        <nav aria-label="Actions">
          <a className="main" href="#/pay">
            <PaperPlaneTilt />
            Pay
          </a>
          <a href="#/receive">
            <QrCode />
            Receive
          </a>
          <a href="#/collect">
            <TrayArrowDown />
            Collect
          </a>
        </nav>
      </div>
      <main className="home">
        <p className="small narrow-only">{NOTICE}</p>
        <section>
          <header>
            <h2>People</h2>
            <a href="#/pay" aria-label="Find someone">
              <MagnifyingGlass />
            </a>
          </header>
          {people.length ? (
            <div className="people">
              {people.map((person) => (
                <a key={person.value} href={payLink(person)}>
                  <Avatar person={person} size={56} />
                  <span>{person.kind === "email" ? person.name.split(" ")[0] : person.name}</span>
                </a>
              ))}
            </div>
          ) : (
            <>
              <p className="quiet">
                Pay {hasInbox ? "an email, an @handle on X or a Stellar address" : "a Stellar address"}. The people you pay
                show here.
              </p>
              {isPractice && <PracticeShop />}
            </>
          )}
        </section>
        {first && (
          <a className="panel" href={`#/payment/${first.entry.id}`}>
            <Line
              icon={<Coin of="xlm" />}
              title={`${format.xlm(first.loan.xlm)} kept`}
              detail={`For ${format.dollars(BigInt(first.entry.amount))} to ${format.readPerson(first.entry.person)?.name}`}
              end={
                <Amount value={format.worth(first.loan.xlm, price)} detail={loans.length > 1 && `1 of ${loans.length}`} />
              }
            />
            <PriceRange limits={first.loan.limits} price={price} />
          </a>
        )}
        {openTrades.length > 0 && (
          <section>
            <header>
              <h2>Open trades</h2>
              <a href="#/trade">See all</a>
            </header>
            {openTrades.slice(0, 3).map((trade) => (
              <FollowedTrade key={trade.number} trade={trade} />
            ))}
          </section>
        )}
        {history.length + trades.length + openTrades.length === 0 && (
          <section>
            <h2>More to try</h2>
            <a href="#/trade">
              <Line
                icon={
                  <span className="avatar plain">
                    <ChartLineUp />
                  </span>
                }
                title={MARKETS.length ? `Trade ${MARKETS.length + 1} markets` : "Trade XLM"}
                detail={MARKETS.length ? "Coins, currencies and gold" : `Buy or sell it on ${network.exchange}`}
                end={<CaretRight />}
              />
            </a>
            <EarnLine />
          </section>
        )}
        {history.length > 0 && (
          <section>
            <header>
              <h2>Recent</h2>
              <a href="#/history">See all</a>
            </header>
            {history.slice(0, 4).map((entry) => (
              <EntryLine key={entry.id + entry.isReceived} entry={entry} view={payments[entry.id]} />
            ))}
          </section>
        )}
      </main>
    </>
  );
}

export const payLink = (person: format.Person, from?: string) =>
  `#/pay?to=${encodeURIComponent(person.kind === "handle" ? person.name : person.value)}${from ? `&from=${from}` : ""}`;
