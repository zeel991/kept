import { Backspace } from "@phosphor-icons/react";
import { useEffect } from "react";

/** An amount in dollars, by touch or on a keyboard. `isOff` while a sheet is open over it. */
export function Keypad({
  onChange,
  isOff = false,
}: {
  onChange: (change: (old: string) => string) => void;
  isOff?: boolean;
}) {
  const press = (key: string) =>
    onChange((old) => {
      if (key === "back") return old.slice(0, -1);
      const next = key === "." && !old ? "0." : old === "0" && key !== "." ? key : old + key;
      return /^\d{1,6}(\.\d{0,2})?$/.test(next) ? next : old;
    });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isOff || event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement) return;
      if (/^[\d.]$/.test(event.key)) press(event.key);
      else if (event.key === "Backspace") press("back");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [isOff]);
  return (
    <div className="keys">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((key) => (
        <button key={key} onClick={() => press(key)}>
          {key}
        </button>
      ))}
      <button aria-label="Delete" onClick={() => press("back")}>
        <Backspace weight="light" />
      </button>
    </div>
  );
}

export const Sum = ({ text }: { text: string }) => (
  <output className={text ? "sum" : "sum empty"} aria-label="Amount">
    <sup>$</sup>
    {text ? [...text].map((digit, index) => <b key={index}>{digit}</b>) : "0"}
  </output>
);
