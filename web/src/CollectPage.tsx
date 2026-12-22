import { useEffect, useState } from "react";
import { useAccount } from "./account";
import { claim, readPayment, type Ending, type PaymentView, type SignedMail } from "./lib/chain";
import { destinationIn, readNotice, signedMail, subjectFor } from "./lib/claim";
import { explain } from "./lib/explain";
import * as format from "./lib/format";
import { addEvent } from "./lib/history";
import { claimAddress, findClaim } from "./lib/inbox";
import { readMessage } from "./mail/message";
import { useTask } from "./useTask";

export function CollectPage({ id }: { id: string }) {
  const account = useAccount();
  const task = useTask();
  const [view, setView] = useState<PaymentView | null>(null);
  const [problem, setProblem] = useState("");
  const [isElsewhere, setIsElsewhere] = useState(false);
  const [elsewhere, setElsewhere] = useState("");
  const [notice, setNotice] = useState<[SignedMail, Ending] | null>(null);
  const [isWaitingForMail, setIsWaitingForMail] = useState(false);
  const [done, setDone] = useState<{ hash: string; to: string } | null>(null);
  useEffect(() => void readPayment(id).then(setView, (error) => setProblem(explain(error))), [id]);

  const ownAddress = account.key.publicKey();
  const payee = format.readPayee(elsewhere);
  const to = isElsewhere ? (payee?.kind === "address" ? payee.value : null) : ownAddress;
  const isForHandle = view?.terms.recipient.tag === "Handle";
  const isReady = to && (!isForHandle || notice);

  const collect = (raw: Uint8Array) =>
    task.run("Checking the provider's signature", async (say) => {
      const message = readMessage(raw);
      const destination = destinationIn(message, id);
      if (!destination) throw new Error("The subject of that email isn't the one shown here.");
      const mail = await signedMail(message);
      say("The signature is real. Collecting the dollars");
      const { hash } = await claim(id, account.key, destination, mail, notice ?? undefined);
      addEvent(id, "Collected", hash);
      setDone({ hash, to: destination });
      setIsWaitingForMail(false);
      await account.refresh();
    });

  useEffect(() => {
    if (!isWaitingForMail || task.isBusy || task.problem || done) return;
    const timer = setInterval(async () => {
      const raw = await findClaim(id).catch(() => null);
      if (raw) collect(raw);
    }, 5_000);
    return () => clearInterval(timer);
  });

  if (!view || !view.isWaiting || view.terms.recipient.tag === "Address") {
    const title = problem ? "This payment didn't load." : view ? "There is nothing to collect here" : "Loading the payment";
    return (
      <main className="alone">
        <h1>{title}</h1>
        <p>{problem || (view && "These dollars have already been collected or taken back.")}</p>
      </main>
    );
  }
  const amount = format.dollars(view.terms.amount);
  if (done) {
    return (
      <main className="alone">
        <h1>{amount} is yours</h1>
        <p>
          It is in {done.to === ownAddress ? "this browser's practice account" : format.short(done.to)}.{" "}
          <a href={format.transactionUrl(done.hash)} target="_blank" rel="noreferrer">
            See the transaction
          </a>
        </p>
      </main>
    );
  }

  const subject = to ? subjectFor(id, to) : "";
  const address = claimAddress(id);
  const inGmail = `https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to: address, su: subject, body: "" })}`;
  const elsewhereMail = `mailto:${address}?subject=${encodeURIComponent(subject)}`;
  return (
    <main className="alone collect">
      <h1>{amount} is waiting for you</h1>
      <p>
        {isForHandle ? "Someone sent it to your handle on X. " : "Someone sent it to your email address. "}
        You collect it with {isForHandle ? "two emails that you" : "one email that you"} can send for free. It waits until{" "}
        {format.day(view.terms.expires)}.
      </p>

      <h2>Where should it go?</h2>
      <fieldset className="choice">
        <label>
          <input type="radio" checked={!isElsewhere} onChange={() => setIsElsewhere(false)} />
          <span>
            <b>This browser's practice account</b>
            <small>{format.short(ownAddress)}</small>
          </span>
        </label>
        <label>
          <input type="radio" checked={isElsewhere} onChange={() => setIsElsewhere(true)} />
          <span>
            <b>Another Stellar account</b>
          </span>
        </label>
      </fieldset>
      {isElsewhere && (
        <label className="field">
          <span>Address</span>
          <input value={elsewhere} onChange={(event) => setElsewhere(event.target.value)} placeholder="G… or C…" spellCheck={false} />
        </label>
      )}

      {isForHandle && (
        <>
          <h2>Show that the handle is yours</h2>
          <p>
            Log in to X in a new browser window. X then emails you “New login to X”, which names your handle. Save that email as a
            file and choose it here. Only its headers and its last lines leave your device.
          </p>
          <FileButton
            label={notice ? "Choose another email" : "Choose the email from X"}
            onFile={(raw) => task.run("Reading the email from X", async () => setNotice(await readNotice(raw)))}
          />
          {notice && <p className="report">This is a real email from X.</p>}
        </>
      )}

      <h2>Send this email</h2>
      <p>
        Send it from {isForHandle ? "the address that X writes to" : "the address that was paid"}. Leave the subject as it is: it says
        where the money goes, and your email provider signs it.
      </p>
      <dl className="letter">
        <div>
          <dt>To</dt>
          <dd>{address}</dd>
        </div>
        <div>
          <dt>Subject</dt>
          <dd>{subject || "Choose where it should go first."}</dd>
        </div>
      </dl>
      <p className="hint">Your address and this subject become public on the test network, and the test inbox is public too.</p>
      <div className="actions" onClick={() => isReady && setIsWaitingForMail(true)}>
        <a className="button" aria-disabled={!isReady} href={isReady ? inGmail : undefined} target="_blank" rel="noreferrer">
          Write it in Gmail
        </a>
        <a className="link" aria-disabled={!isReady} href={isReady ? elsewhereMail : undefined}>
          Use another email app
        </a>
      </div>
      <p className="report" role="status">
        {task.step ? `${task.step}…` : isWaitingForMail && !task.problem ? "Waiting for your email. It usually takes under a minute…" : ""}
      </p>
      {task.problem && <p className="problem" role="alert">{task.problem}</p>}
      {isWaitingForMail && (
        <details>
          <summary>It doesn't arrive?</summary>
          <p>
            Send the same email to another address of yours, save the copy that arrives there as a file, and choose it here. A copy
            from the Sent folder doesn't work, because providers sign an email as it leaves.
          </p>
          <FileButton label="Choose the saved email" onFile={collect} />
        </details>
      )}
    </main>
  );
}

function FileButton({ label, onFile }: { label: string; onFile: (raw: Uint8Array) => void }) {
  return (
    <label className="button quiet file">
      {label}
      <input
        type="file"
        accept=".eml,message/rfc822,text/plain"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(new Uint8Array(await file.arrayBuffer()));
        }}
      />
    </label>
  );
}
