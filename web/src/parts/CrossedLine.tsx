import { CheckCircle, GlobeHemisphereWest, Hourglass } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { CHAINS, finishOn, readAttestation, type Attestation } from "../lib/crossing";
import { Line, Problem } from "./bits";
import { useTask } from "./useTask";

/** Where a payment to another chain stands: Circle signs for it, then anyone finishes it there. */
export function CrossedLine({ hash, chainKey, to }: { hash: string; chainKey: string; to: string }) {
  const chain = CHAINS[chainKey];
  const [state, setState] = useState<Attestation | null>(null);
  const [finished, setFinished] = useState("");
  const task = useTask();
  useEffect(() => {
    let isStale = false;
    const look = () =>
      readAttestation(hash).then(
        (found) => !isStale && setState(found),
        (error) => console.warn(error),
      );
    look();
    const timer = setInterval(() => state?.status !== "complete" && look(), 10_000);
    return () => {
      isStale = true;
      clearInterval(timer);
    };
  }, [hash, state?.status]);
  if (!chain) return null;
  const isReady = state?.status === "complete";
  return (
    <>
      <Line
        icon={<span className="avatar plain">{isReady ? <CheckCircle /> : <Hourglass />}</span>}
        title={isReady ? `Circle has signed. Ready on ${chain.name}` : "Circle is signing for it"}
        detail={isReady ? `USDC for ${to.slice(0, 6)}…${to.slice(-4)}, once someone finishes it there` : "This takes a few minutes"}
      />
      {isReady && !finished && (
        <button
          className="button light"
          disabled={task.isBusy}
          onClick={() =>
            task.run(`Finishing on ${chain.name}`, async () =>
              setFinished(await finishOn(chain, state!.message!, state!.attestation!)),
            )
          }
        >
          {task.step ? `${task.step}…` : `Finish on ${chain.name} with a wallet`}
        </button>
      )}
      {finished && (
        <a href={`${chain.explorer}/tx/${finished}`} target="_blank" rel="noreferrer">
          <Line
            icon={<span className="avatar plain"><GlobeHemisphereWest /></span>}
            title={`Sent on ${chain.name}`}
            detail="See the transaction there"
          />
        </a>
      )}
      <Problem text={task.problem} />
    </>
  );
}
