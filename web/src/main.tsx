import "@fontsource-variable/figtree";
import { ChartLineUp, ClockCounterClockwise, House, Scan, User, type Icon } from "@phosphor-icons/react";
import { Component, StrictMode, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { AccountProvider, useAccount } from "./account";
import { AccountPage } from "./pages/AccountPage";
import { ActivityPage } from "./pages/ActivityPage";
import { CollectPage, CollectStart } from "./pages/CollectPage";
import { EarnPage } from "./pages/EarnPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";
import { MarketPage } from "./pages/MarketPage";
import { MissingPage } from "./pages/MissingPage";
import { OpenPage } from "./pages/OpenPage";
import { PaidPage } from "./pages/PaidPage";
import { PaymentPage } from "./pages/PaymentPage";
import { PayPage } from "./pages/PayPage";
import { PositionPage } from "./pages/PositionPage";
import { ReceivePage } from "./pages/ReceivePage";
import { ScanPage } from "./pages/ScanPage";
import { SwapPage } from "./pages/SwapPage";
import { TradedPage } from "./pages/TradedPage";
import { TradePage } from "./pages/TradePage";
import { XlmPage } from "./pages/XlmPage";
import { isPractice, NOTICE } from "./lib/network";
import { marketOf } from "./lib/trading";
import { Practice } from "./parts/Practice";
import { Lines, Wordmark } from "./parts/Mark";
import { useWatch } from "./parts/useWatch";
import "./style.css";

interface Route {
  page: string;
  id: string;
  step: string;
  query: URLSearchParams;
}
function readRoute(hash: string): Route {
  const [path, query] = hash.slice(1).split("?");
  const [, page = "", id = "", step = ""] = path.split("/");
  return { page, id, step, query: new URLSearchParams(query) };
}

/** How far a page is from the tabs, which decides the side it comes in from. */
function depthOf({ page, id, step, query }: Route): number {
  if (page === "paid" || page === "traded") return 9;
  if (page === "position" || page === "payment") return 2;
  if (page === "pay") return query.has("to") ? 3 : 2;
  if (page === "trade") return step ? 2 : id ? 1 : 0;
  return TABS.some(([tab]) => tab === page) ? 0 : 1;
}
type Enter = "forward" | "back" | "tab" | "done";
function enterFrom(old: Route, next: Route): Enter {
  const [from, to] = [depthOf(old), depthOf(next)];
  return to === 9 ? "done" : from === 9 || from === to ? "tab" : to > from ? "forward" : "back";
}

function useRoute() {
  const [state, setState] = useState({ hash: location.hash, enter: "tab" as Enter });
  useEffect(() => {
    const update = () =>
      setState((old) => ({
        hash: location.hash,
        enter: enterFrom(readRoute(old.hash), readRoute(location.hash)),
      }));
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return { ...state, route: readRoute(state.hash) };
}

const TABS: [string, string, Icon][] = [
  ["", "Home", House],
  ["trade", "Trade", ChartLineUp],
  ["scan", "Scan", Scan],
  ["history", "History", ClockCounterClockwise],
  ["account", "Account", User],
];

function Page({ page, id, step, query }: Route) {
  const market = marketOf(id);
  switch (page) {
    case "pay":
      return <PayPage query={query} />;
    case "paid":
      return <PaidPage id={id} />;
    case "payment":
      return <PaymentPage id={id} />;
    case "collect":
      return id ? <CollectPage key={id} id={id} /> : <CollectStart />;
    case "receive":
      return <ReceivePage />;
    case "scan":
      return <ScanPage />;
    case "trade":
      if (!id) return <TradePage />;
      if (id === "XLM") return step ? <SwapPage key={step} isBuy={step === "buy"} /> : <XlmPage />;
      if (!market) return <MissingPage />;
      return step === "up" || step === "down" ? (
        <OpenPage key={step} market={market} isUp={step === "up"} start={query.get("amount") ?? ""} />
      ) : (
        <MarketPage market={market} />
      );
    case "position":
      return <PositionPage number={Number(id)} />;
    case "earn":
      return <EarnPage />;
    case "traded":
      return <TradedPage hash={id} />;
    case "history":
      return <HistoryPage />;
    case "activity":
      return <ActivityPage />;
    case "account":
      return <AccountPage />;
    default:
      return <HomePage />;
  }
}

/** Keeps the tabs and the rest of the app if one page breaks. */
class Guard extends Component<{ children: ReactNode }, { isBroken: boolean }> {
  state = { isBroken: false };
  static getDerivedStateFromError = () => ({ isBroken: true });
  render() {
    if (!this.state.isBroken) return this.props.children;
    return (
      <main className="page">
        <p className="quiet">This page didn't open. Your money and your trades are safe on the network.</p>
        <a className="button" href="#/" onClick={() => setTimeout(() => location.reload())}>
          Start again
        </a>
      </main>
    );
  }
}

function App() {
  useWatch();
  const { hash, enter, route } = useRoute();
  const screen = useRef<HTMLDivElement>(null);
  const { openTrades, isBehind } = useAccount();
  /** What the price slider beside the app moves. */
  const beside =
    route.page === "position"
      ? openTrades.find(({ number }) => number === Number(route.id))?.market
      : marketOf(route.id)?.symbol;
  const isTab = route.page !== "scan" && !route.id && TABS.some(([page]) => page === route.page);
  // Going back finds a page where it was left.
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    screen.current?.scrollTo(0, enter === "back" ? (places.current.get(hash) ?? 0) : 0);
  }, [hash, enter]);
  return (
    <>
      <aside className="beside">
        <Lines x={300} y={200} />
        <Wordmark size={54} />
        <p>
          Pay straight from a trade,
          <br />
          and keep the rest of it open.
          <br />
          Any shop, email address or @handle on X will do.
        </p>
        {isPractice && <Practice key={beside} symbol={beside} />}
        <small>{NOTICE}</small>
      </aside>
      <div className="app">
        <div
          className="screen"
          ref={screen}
          data-enter={enter}
          onScroll={(event) => places.current.set(hash, event.currentTarget.scrollTop)}
        >
          <Guard key={hash}>
            <Page {...route} />
          </Guard>
        </div>
        {isBehind && (
          <p className="behind" role="status">
            No connection. Prices and balances may be old.
          </p>
        )}
        {isTab && (
          <nav className="tabs" aria-label="Pages">
            {TABS.map(([page, name, Icon]) => (
              <a
                key={name}
                href={`#/${page}`}
                aria-label={name}
                {...(page === route.page && { "aria-current": "page" as const })}
              >
                <Icon weight={page === route.page ? "fill" : "regular"} />
                {name !== "Scan" && name}
              </a>
            ))}
          </nav>
        )}
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AccountProvider>
      <App />
    </AccountProvider>
  </StrictMode>,
);
