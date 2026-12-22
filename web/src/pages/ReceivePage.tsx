import { QRCodeSVG } from "qrcode.react";
import { useAccount } from "../account";
import * as format from "../lib/format";
import { isPractice } from "../lib/network";
import { TopBar } from "../parts/bits";
import { useShare } from "../parts/useShare";

export function ReceivePage() {
  const { address } = useAccount();
  const share = useShare();
  const link = `${location.href.split("#")[0]}#/pay?to=${address}`;
  return (
    <>
      <TopBar title="Receive" />
      <main className="page receive">
        <div className="code">
          <QRCodeSVG
            value={link}
            size={232}
            level="M"
            fgColor="#04261c"
            bgColor="#f4f6f5"
            title="Code that pays this account"
          />
          <b>{format.short(address)}</b>
          <small>{isPractice ? "Practice account" : "Your account"} on Stellar</small>
        </div>
        <p className="quiet">Whoever scans this can pay you in Pata.</p>
        <div className="buttons">
          <button className="button quiet" onClick={() => share.run(address, "Stellar address")}>
            Copy address
          </button>
          <button className="button" onClick={() => share.run(link, "Pay me with Pata")}>
            Share link
          </button>
        </div>
        <p className="status" role="status">
          {share.done && "Copied"}
        </p>
      </main>
    </>
  );
}
