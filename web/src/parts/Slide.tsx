// Slide to pay. A keyboard or a screen reader can press it instead.

import { ArrowRight, CircleNotch } from "@phosphor-icons/react";
import { useRef, useState, type PointerEvent } from "react";

const KNOB = 62;

export function Slide({
  label,
  busyLabel,
  isDisabled,
  onDone,
}: {
  label: string;
  busyLabel: string;
  isDisabled: boolean;
  onDone: () => void;
}) {
  const track = useRef<HTMLButtonElement>(null);
  const start = useRef<number | null>(null);
  const [moved, setMoved] = useState(0);
  const room = () => track.current!.clientWidth - KNOB;

  const onMove = (event: PointerEvent) => {
    if (start.current !== null) setMoved(Math.min(Math.max(event.clientX - start.current, 0), room()));
  };
  const onEnd = () => {
    if (start.current === null) return;
    start.current = null;
    if (moved > room() * 0.8 && !isDisabled) onDone();
    setMoved(0);
  };
  const isBusy = busyLabel !== "";
  return (
    <button
      ref={track}
      className={`slide${start.current !== null ? " moving" : ""}`}
      disabled={isDisabled}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = event.clientX;
      }}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onClick={(event) => event.detail === 0 && onDone()}
    >
      <i style={{ transform: `translateX(${moved}px)` }}>{isBusy ? <CircleNotch className="turning" /> : <ArrowRight />}</i>
      <span style={{ opacity: 1 - moved / 160 }}>{busyLabel || label}</span>
    </button>
  );
}
