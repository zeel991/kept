import { useEffect, useState } from "react";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const LASTS = 420;

/** Lets a number on the screen run to its new value. It starts out exact and always ends exact. */
export function useSmooth<T extends bigint | null>(value: T): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (shown === value) return;
    if (value === null || shown === null || calm.matches || document.hidden) return setShown(value);
    const start = performance.now();
    const way = Number(value - shown);
    const step = (now: number) => {
      const left = 1 - Math.min(Math.max((now - start) / LASTS, 0), 1);
      setShown(left ? ((value - BigInt(Math.round(way * left ** 3))) as T) : value);
      if (left) frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    // A window behind others gets hardly any frames, and must not show an old amount for that.
    const end = setTimeout(() => setShown(value), LASTS + 150);
    return () => (cancelAnimationFrame(frame), clearTimeout(end));
  }, [value]);
  return shown ?? value;
}
