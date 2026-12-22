import { useRef, useState } from "react";
import { explain, type Asked } from "../lib/explain";

type Work = (say: (step: string) => void) => Promise<void>;

let running = 0;
/** Closing the page in the middle of something only keeps the app from telling how it ended. */
globalThis.addEventListener?.("beforeunload", (event) => running > 0 && event.preventDefault());

/** Runs something slow, and keeps what to tell the person about it. */
export function useTask(asked: Asked = "payment") {
  const [step, setStep] = useState("");
  const [problem, setProblem] = useState("");
  const isRunning = useRef(false);
  const latest = useRef(0);

  /** Starts over if it is still busy. What the one before had to say no longer counts. */
  const restart = async (first: string, work: Work) => {
    const turn = ++latest.current;
    const isLatest = () => turn === latest.current;
    setProblem("");
    setStep(first);
    try {
      await work((next) => isLatest() && setStep(next));
    } catch (error) {
      if (isLatest()) setProblem(explain(error, asked));
    } finally {
      if (isLatest()) setStep("");
    }
  };
  /** One at a time: a second tap can come before the button is off. */
  const run = async (first: string, work: Work) => {
    if (isRunning.current) return;
    isRunning.current = true;
    running++;
    await restart(first, work);
    isRunning.current = false;
    running--;
  };
  return { step, problem, isBusy: step !== "", run, restart };
}
