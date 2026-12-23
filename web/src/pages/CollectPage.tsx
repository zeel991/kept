import { CaretRight, Check, EnvelopeSimple, Eye, Warning } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useAccount } from "../account";
import { claim, readPayment, takesReadableSubject, type Ending, type PaymentView, type SignedMail } from "../lib/chain";
import { bodyFor, canCollect, checkKey, destinationIn, readNotice, readSecret, signedMail, strangeKeys, subjectFor } from "../lib/claim";
import { explain } from "../lib/explain";
import * as format from "../lib/format";
import { addEvent, remember } from "../lib/history";
import { claimAddress, findClaim } from "../lib/inbox";
import { isFree, isPractice, network } from "../lib/network";
import { Coin, Line, Problem, TopBar } from "../parts/bits";
import { Sheet } from "../parts/Sheet";
import { useTask } from "../parts/useTask";
import { readMessage } from "../mail/message";
import { followText } from "./ScanPage";

const NOTHING = "There is nothing to collect here. These dollars were collected already, or went back.";
const CUT = "This link is missing its end. Ask whoever paid you for the whole link: collecting needs the secret at its end.";

/** Someone who was sent a link can also paste it here. */
export function CollectStart() {
  const [text, setText] = useState("");
  const link = followText(text);
  const isRight = link?.startsWith("#/collect/");
  return (
    <>
      <TopBar title="Collect" />
      <main className="page">
        <p className="lead">
          Someone paid your email address or your handle on X? Open the link that they sent you, or paste it here.
        </p>
        <form
          className="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (isRight) location.hash = link!;
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Link to the payment"
            aria-label="Link to the payment"
          />
        </form>
        {text && !isRight && <p className="quiet">That isn't a link to a payment.</p>}
        <a className="button" aria-disabled={!isRight} href={isRight ? link! : undefined}>
          Continue
        </a>
      </main>
    </>
  );
}

export function CollectPage({ id, secret: text }: { id: string; secret: string }) {
  const secret = readSecret(text);
  const account = useAccount();
  const task = useTask();
  const [view, setView] = useState<PaymentView | null>(null);
  const [problem, setProblem] = useState("");
  const [to, setTo] = useState(account.address);
  const [isChoosing, setIsChoosing] = useState(false);
  const [notice, setNotice] = useState<[SignedMail, Ending] | null>(null);
  const [isWaitingForMail, setIsWaitingForMail] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // Keys that the payer listed, but the provider doesn't publish.
  const [strange, setStrange] = useState<string[]>([]);
  // Payments from before Dec 23 take the bare claim as their subject.
  const [isReadable, setIsReadable] = useState(true);
  useEffect(() => {
    takesReadableSubject(id).then(setIsReadable, () => setIsReadable(false));
  }, [id]);
  useEffect(() => {
    if (!secret) return setProblem(CUT);
    readPayment(id).then(
      (found) => (found ? setView(found) : setProblem(NOTHING)),
      (error) => setProblem(explain(error)),
    );
  }, [id]);
  // X's keys can be checked at once. An inbox's can once its address is known, from the email.
  useEffect(() => {
    if (view?.terms.recipient.tag === "Handle") strangeKeys(view.terms.recipient, "x.com").then(setStrange, console.error);
  }, [view]);

  const isForHandle = view?.terms.recipient.tag === "Handle";
  const isReady = !isForHandle || notice !== null;

  const collect = (raw: Uint8Array) =>
    task.run("Checking the provider's signature", async (say) => {
      const message = readMessage(raw);
      const destination = destinationIn(message, id);
      if (!destination) throw new Error("The subject of that email isn't the one shown here.");
      const mail = await signedMail(message);
      await checkKey(message, mail, view!.terms.recipient);
      const domain = message.from.match(/@([^@>\s]+)>?$/)?.[1].toLowerCase() ?? "";
      strangeKeys(view!.terms.recipient, domain).then(setStrange, console.error);
      say("The signature is real. Collecting the dollars");
      const { hash } = await claim(id, secret!, account.key, destination, mail, notice ?? undefined);
      addEvent(id, "collected", hash);
      if (destination === account.address) {
        const { payer, amount } = view!.terms;
        remember(
          { id, isReceived: true, isTransfer: false, person: payer, note: "", amount: amount.toString(), keptXlm: null },
          hash,
        );
      }
      setDone(hash);
      setIsWaitingForMail(false);
      await account.refresh();
    });

  const find = ({ terms }: PaymentView) => findClaim(id, secret!, (raw) => canCollect(raw, id, terms.recipient));

  // An email that was sent before this page was closed may be here by now.
  useEffect(() => {
    if (view?.isWaiting && view.terms.recipient.tag === "Email") {
      find(view).then((raw) => raw && setIsWaitingForMail(true), console.error);
    }
  }, [id, view]);

  // Someone may send the email from another device, without pressing a button here. So the page
  // keeps looking for it while it is open.
  useEffect(() => {
    const isReady = view?.isWaiting && view.terms.recipient.tag !== "Address" && (!isForHandle || notice);
    if (!secret || !isReady || task.isBusy || task.problem || done) return;
    const timer = setInterval(async () => {
      const raw = await find(view!).catch(() => null);
      if (raw) collect(raw);
    }, isWaitingForMail ? 5_000 : 10_000);
    return () => clearInterval(timer);
  });

  if (!secret || !view || !view.isWaiting || view.terms.recipient.tag === "Address") {
    return done ? (
      <Collected amount={view!.terms.amount} hash={done} to={to} />
    ) : (
      <>
        <TopBar title="Collect" />
        <main className="page">
          <p className="quiet">{problem || (view ? NOTHING : "Loading…")}</p>
        </main>
      </>
    );
  }
  if (done) return <Collected amount={view.terms.amount} hash={done} to={to} />;

  const subject = subjectFor(id, to, isReadable);
  const address = claimAddress(id, secret);
  // The inbox turns away an email with nothing in it, so the email says what it is in a few lines.
  // Nothing in it is private: the inbox is public.
  const [contract, number] = id.split("-");
  const body = bodyFor({
    amount: format.dollars(view.terms.amount),
    paidTo: isForHandle ? `my handle on X` : "my email address",
    payment: `${format.short(contract)}-${number}`,
    into: format.short(to),
    until: format.date(view.terms.expires),
    app: location.href.split("#")[0].replace(/\?.*$/, ""),
  });
  const inGmail = `https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to: address, su: subject, body })}`;
  const elsewhere = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const steps = isForHandle ? 2 : 1;
  return (
    <>
      <TopBar title="Collect" />
      <main className="page collect">
        <div className="gift">
          <h1>{format.dollars(view.terms.amount)}</h1>
          <p>
            is waiting for your {isForHandle ? "handle on X" : "email address"} until {format.date(view.terms.expires)}.
            {isFree && " These are practice dollars, worth nothing."}
          </p>
        </div>
        {strange.length > 0 && (
          <div className="warning">
            <Warning />
            <p>
              <b>Collect this before you rely on it.</b> The payment also accepts email signed with keys that{" "}
              {strange.join(" and ")} doesn't publish. Whoever paid could have listed a key of their own and collect the
              dollars back first. Don't hand anything over until they are in your account.
            </p>
          </div>
        )}
        <button className="panel" onClick={() => setIsChoosing(true)}>
          <Line
            icon={<Coin of="dollars" />}
            title={
              to !== account.address ? "To another account" : isPractice ? "To this practice account" : "To your account"
            }
            detail={format.short(to)}
            end={<CaretRight />}
          />
        </button>

        {isForHandle && (
          <section className="step">
            <h2>1. Show that the handle is yours</h2>
            <p>
              Log in to X in a private window. X emails you “New login to X”, which names your handle. Save that email as a
              file and choose it here. Only its headers and last lines leave this device.
            </p>
            {notice ? (
              <p className="good">
                <Check /> A real email from X
              </p>
            ) : (
              <FileButton
                label="Choose the email from X"
                onFile={(raw) => task.run("Reading it", async () => setNotice(await readNotice(raw)))}
              />
            )}
          </section>
        )}

        <section className="step">
          <h2>{steps === 2 ? "2. Send this email" : "Send this email"}</h2>
          <p>
            From {isForHandle ? "the address that X writes to" : "the address that was paid"}, with the subject as it is.
            Your email provider signs it, and that signature is the proof. The subject names this payment and the account
            that gets it, so the dollars can go nowhere else. Nobody asks you for a password or a code.
          </p>
          <dl className="letter">
            <dt>To</dt>
            <dd>{address}</dd>
            <dt>Subject</dt>
            <dd>{subject}</dd>
          </dl>
          <div className="warning">
            <Eye />
            <p>
              <b>Your name and email address become public.</b> The email's sender, subject and date stay on {network.name}{" "}
              for anyone to read, next to the account that gets the dollars. The inbox is public too, so write nothing else in
              the email. If you mind, don't collect: the payer gets the dollars back.
            </p>
          </div>
          <div className="buttons" onClick={() => isReady && setIsWaitingForMail(true)}>
            <a className="button quiet" aria-disabled={!isReady} href={isReady ? elsewhere : undefined}>
              Another app
            </a>
            <a
              className="button"
              aria-disabled={!isReady}
              href={isReady ? inGmail : undefined}
              target="_blank"
              rel="noreferrer"
            >
              Write in Gmail
            </a>
          </div>
        </section>
        <p className="status" role="status">
          {task.step
            ? `${task.step}…`
            : isWaitingForMail && !task.problem
              ? `Waiting for your email. It can take up to ten minutes${isForHandle ? ", so keep this page open" : ""}…`
              : ""}
        </p>
        <Problem text={task.problem} />
        {isWaitingForMail && (
          <details>
            <summary>It doesn't arrive?</summary>
            <p>
              Send the same email to another address of yours, save the copy that arrives there, and choose it here. A copy
              from the Sent folder doesn't work, because providers sign an email as it leaves.
            </p>
            <FileButton label="Choose the saved email" onFile={collect} />
          </details>
        )}
      </main>
      {isChoosing && (
        <Destination
          to={to}
          own={account.address}
          onChoose={(next) => (setTo(next), setIsChoosing(false))}
          onClose={() => setIsChoosing(false)}
        />
      )}
    </>
  );
}

const Collected = ({ amount, hash, to }: { amount: bigint; hash: string; to: string }) => (
  <main className="finished">
    <div className="tick">
      <Check />
    </div>
    <h1>{format.dollars(amount)}</h1>
    <h2>is yours</h2>
    <a className="when" href={format.transactionUrl(hash)} target="_blank" rel="noreferrer">
      In account {format.short(to)}
    </a>
    <footer>
      <a className="button light" href="#/">
        Done
      </a>
    </footer>
  </main>
);

function Destination({
  to,
  own,
  onChoose,
  onClose,
}: {
  to: string;
  own: string;
  onChoose: (to: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(to === own ? "" : to);
  const person = format.readPerson(text);
  return (
    <Sheet label="Where to" onClose={onClose}>
      <h2>Where should it go?</h2>
      <button className="option" aria-pressed={to === own} onClick={() => onChoose(own)}>
        <Line
          icon={<Coin of="dollars" />}
          title={isPractice ? "This practice account" : "Your account"}
          detail={format.short(own)}
        />
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (person?.kind === "address") onChoose(person.value);
        }}
      >
        <label className="search">
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Another Stellar address, G…"
            aria-label="Another Stellar address"
            spellCheck={false}
          />
        </label>
        <button className="button" disabled={person?.kind !== "address"}>
          Use this address
        </button>
      </form>
    </Sheet>
  );
}

function FileButton({ label, onFile }: { label: string; onFile: (raw: Uint8Array) => void }) {
  return (
    <label className="button quiet file">
      <EnvelopeSimple />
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
