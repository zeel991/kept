import { useState } from "react";
import { explain } from "../lib/explain";

/** Runs one slow thing at a time, and keeps what to tell the person about it. */
export function useTask(ofMarket = false) {
  const [step, setStep] = useState("");
  const [problem, setProblem] = useState("");
  const run = async (first: string, work: (say: (step: string) => void) => Promise<void>) => {
    setProblem("");
    setStep(first);
    try {
      await work(setStep);
    } catch (error) {
      setProblem(explain(error, ofMarket));
    } finally {
      setStep("");
    }
  };
  return { step, problem, isBusy: step !== "", run };
}
