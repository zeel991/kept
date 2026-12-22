import { useEffect, useRef, type ReactNode } from "react";

/** Comes up from the bottom of the app, over the page. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
    dialog.current!.focus(); // Otherwise the first control inside gets it.
  }, []);
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className="sheet"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === dialog.current && onClose()}
    >
      <div>{children}</div>
    </dialog>
  );
}
