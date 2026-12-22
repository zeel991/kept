import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** Comes up from the bottom of the app, over the page. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
    dialog.current!.focus(); // Otherwise the first control inside gets it.
  }, []);
  // The sheet is gone at once, so that nothing has to wait for it. A picture of it moves out.
  useLayoutEffect(() => {
    const own = dialog.current!;
    const opened = Date.now();
    return () => {
      if (Date.now() - opened < 100) return;
      const picture = own.cloneNode(true) as HTMLElement;
      // A copied list shows its first choice, not the one that was made.
      const lists = own.querySelectorAll("select");
      picture.querySelectorAll("select").forEach((list, index) => (list.value = lists[index].value));
      picture.removeAttribute("aria-label");
      picture.classList.add("leaving");
      picture.inert = true;
      const dark = document.createElement("div");
      dark.className = "undim";
      document.body.append(dark, picture);
      setTimeout(() => (dark.remove(), picture.remove()), 200);
    };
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
