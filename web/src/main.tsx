import "@fontsource-variable/figtree";
import { ChartLineUp, ClockCounterClockwise, House, Scan, User, type Icon } from "@phosphor-icons/react";
import { StrictMode, useEffect, useRef, useState } from "react";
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
import { marketOf } from "./lib/trading";
import { Practice } from "./parts/Practice";
import { Lines, Wordmark } from "./parts/Mark";
import { useWatch } from "./parts/useWatch";
import "./style.css";

function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  const [path, query] = hash.slice(1).split("?");
  const [, page = "", id = "", step = ""] = path.split("/");
  return { page, id, step, query: new URLSearchParams(query) };
}

const TABS: [string, string, Icon][] = [
  ["", "Home", House],
  ["trade", "Trade", ChartLineUp],
  ["scan", "Scan", Scan],
  ["history", "History", ClockCounterClockwise],
  ["account", "Account", User],
];

function Page({ page, id, step, query }: ReturnType<typeof useRoute>) {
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
      return step ? <OpenPage key={step} market={market} isUp={step === "up"} /> : <MarketPage market={market} />;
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

function App() {
  useWatch();
  const route = useRoute();
  const screen = useRef<HTMLDivElement>(null);
  const { openTrades } = useAccount();
  /** What the price slider beside the app moves. */
  const beside =
    route.page === "position"
      ? openTrades.find(({ number }) => number === Number(route.id))?.market
      : marketOf(route.id)?.symbol;
  const isTab = route.page !== "scan" && !route.id && TABS.some(([page]) => page === route.page);
  useEffect(() => void screen.current?.scrollTo(0, 0), [route.page, route.id, route.step]);
  return (
    <>
      <aside className="beside">
        <Lines x={300} y={200} />
        <Wordmark size={54} />
        <p>
          Trade, and pay from your position.
          <br />
          Any email, @handle on X or Stellar address will do.
        </p>
        <Practice key={beside} symbol={beside} />
        <small>This is Stellar's test network. Nothing here has any value.</small>
      </aside>
      <div className="app">
        <div className="screen" ref={screen}>
          <Page {...route} />
        </div>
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
