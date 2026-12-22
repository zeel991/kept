import "@fontsource-variable/hanken-grotesk";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AccountProvider, useAccount } from "./account";
import { CollectPage } from "./CollectPage";
import * as format from "./lib/format";
import { PaymentPage } from "./PaymentPage";
import { PaymentsPage } from "./PaymentsPage";
import { PayPage } from "./PayPage";
import "./style.css";

function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => {
      setHash(location.hash);
      scrollTo(0, 0);
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  const [path, query] = hash.slice(1).split("?");
  const [, page = "", id = ""] = path.split("/");
  return { page, id, query: new URLSearchParams(query) };
}

function App() {
  const { page, id, query } = useRoute();
  const { balances } = useAccount();
  const current = (isCurrent: boolean) => (isCurrent ? { "aria-current": "page" as const } : {});
  return (
    <>
      <header>
        <a className="brand" href="#/">
          Kept
        </a>
        <nav>
          <a href="#/" {...current(page === "" || page === "pay")}>
            Pay
          </a>
          <a href="#/payments" {...current(page.startsWith("payment"))}>
            Payments
          </a>
        </nav>
        <p>
          Test network<span>{format.xlm(balances.xlm)}</span>
          <span>{format.dollars(balances.dollars)}</span>
        </p>
      </header>
      {page === "collect" ? (
        <CollectPage key={id} id={id} />
      ) : page === "payment" ? (
        <PaymentPage key={id} id={id} />
      ) : page === "payments" ? (
        <PaymentsPage />
      ) : (
        <PayPage query={query} />
      )}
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
