// Things that this browser keeps. Every open tab of the app shares them.

import { useSyncExternalStore } from "react";
import { connected } from "./wallet";

export interface Stored<T> {
  read: () => T;
  change: (next: (old: T) => T) => void;
  use: () => T;
}

export function stored<T>(name: string, empty: T): Stored<T> {
  /** Every account has its own. */
  const key = connected ? `${name}.${connected.address}` : name;
  let text: string | null = null;
  let value = empty;
  const listeners = new Set<() => void>();
  /** Another tab may have changed it since the last look. */
  const read = () => {
    const now = localStorage.getItem(key);
    if (now !== text) [text, value] = [now, now ? JSON.parse(now) : empty];
    return value;
  };
  const tell = () => listeners.forEach((listener) => listener());
  read();
  globalThis.addEventListener?.("storage", (event) => event.key === key && tell());
  return {
    read,
    change: (next) => {
      value = next(read());
      text = JSON.stringify(value);
      localStorage.setItem(key, text);
      tell();
    },
    use: () => useSyncExternalStore((listener) => (listeners.add(listener), () => listeners.delete(listener)), read),
  };
}
