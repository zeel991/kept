import { useState } from "react";

/** Shares a link the way the device does, or copies it. */
export function useShare() {
  const [done, setDone] = useState("");
  const run = async (url: string, title: string, text?: string) => {
    const canShare = navigator.share !== undefined && matchMedia("(pointer: coarse)").matches;
    try {
      if (canShare) await navigator.share({ url, title, text });
      else await navigator.clipboard.writeText(url);
    } catch {
      return; // The person closed the device's own sheet.
    }
    if (canShare) return;
    setDone("Link copied");
    setTimeout(() => setDone(""), 2_500);
  };
  return { run, done };
}
