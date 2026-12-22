import "@fontsource-variable/figtree";
import { ChartLineUp, ClockCounterClockwise, House, Scan, User, type Icon } from "@phosphor-icons/react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AccountProvider } from "./account";
import { AccountPage } from "./pages/AccountPage";
import { ActivityPage } from "./pages/ActivityPage";
import { CollectPage, CollectStart } from "./pages/CollectPage";
import { EarnPage } from "./pages/EarnPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";
import { PaidPage } from "./pages/PaidPage";
import { PaymentPage } from "./pages/PaymentPage";
import { PayPage } from "./pages/PayPage";
import { ReceivePage } from "./pages/ReceivePage";
import { ScanPage } from "./pages/ScanPage";
import { SwapPage } from "./pages/SwapPage";
import { TradedPage } from "./pages/TradedPage";
import { TradePage } from "./pages/TradePage";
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
  const [, page = "", id = ""] = path.split("/");
  return { page, id, query: new URLSearchParams(query) };
}

const TABS: [string, string, Icon][] = [
  ["", "Home", House],
  ["trade", "Trade", ChartLineUp],
  ["scan", "Scan", Scan],
  ["history", "History", ClockCounterClockwise],
  ["account", "Account", User],
];

function Page({ page, id, query }: ReturnType<typeof useRoute>) {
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
      return id ? <SwapPage key={id} isBuy={id === "buy"} /> : <TradePage />;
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
  const isTab = route.page !== "scan" && !route.id && TABS.some(([page]) => page === route.page);
  useEffect(() => void screen.current?.scrollTo(0, 0), [route.page, route.id]);
  return (
    <>
      <aside className="beside">
        <Lines x={300} y={200} />
        <Wordmark size={54} />
        <p>
          Trade XLM, and pay from your position.
          <br />
          Any email, @handle on X or Stellar address will do.
        </p>
        <Practice />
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
