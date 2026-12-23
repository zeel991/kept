import { ImageSquare } from "@phosphor-icons/react";
import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { readPerson } from "../lib/format";
import { readHistory } from "../lib/history";
import { TopBar } from "../parts/bits";
import { payLink } from "./PayPage";

/** Where a code or a pasted link leads in this app, or `null` if it's for something else. */
export function followText(text: string): string | null {
  const value = text.trim();
  const own = value.match(/#\/(?:pay\?\S+|collect\/C[A-Z2-7]{55}-\d+(?:\/[\w-]{43})?|(?:paid|payment)\/C[A-Z2-7]{55}-\d+)$/)?.[0];
  // Whoever paid may have copied the address of their own page. The secret is in this browser.
  const paid = own?.match(/^#\/(?:paid|payment)\/(.+)$/)?.[1];
  if (paid) {
    const secret = readHistory().find((entry) => entry.id === paid && !entry.isReceived)?.secret;
    return `#/collect/${paid}${secret ? `/${secret}` : ""}`;
  }
  if (own) return own;
  // Stellar wallets show codes in this form, which SEP-7 describes.
  const wallet = value.startsWith("web+stellar:pay?") && new URLSearchParams(value.split("?")[1]);
  const person = readPerson(wallet ? (wallet.get("destination") ?? "") : value);
  if (!person) return null;
  const amount = wallet && wallet.get("amount");
  return payLink(person) + (amount ? `&amount=${amount}` : "");
}

export function ScanPage() {
  const video = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState("Point at a Pata code or a Stellar address");
  const [hasCamera, setHasCamera] = useState(true);

  const read = (source: CanvasImageSource, width: number, height: number): boolean => {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 900 / Math.max(width, height));
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(data, canvas.width, canvas.height);
    const link = found && followText(found.data);
    if (link) location.hash = link;
    else if (found) setMessage("That code isn't a payment");
    return Boolean(link);
  };

  useEffect(() => {
    let stream: MediaStream | undefined;
    let isOver = false;
    let timer = 0;
    (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (isOver) return stream.getTracks().forEach((track) => track.stop());
      const element = video.current!;
      element.srcObject = stream;
      await element.play();
      timer = window.setInterval(() => read(element, element.videoWidth, element.videoHeight) && clearInterval(timer), 250);
    })().catch(() => {
      setHasCamera(false);
      setMessage("The camera is off. Choose a picture of the code instead");
    });
    return () => {
      isOver = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="scan">
      <TopBar title="Scan" />
      <main>
        <div className="view">{hasCamera && <video ref={video} muted playsInline />}</div>
        <p role="status">{message}</p>
        <label className="button light file">
          <ImageSquare />
          Choose a picture
          <input
            type="file"
            accept="image/*"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              const picture = await createImageBitmap(file);
              if (!read(picture, picture.width, picture.height)) setMessage("There is no payment code in that picture");
            }}
          />
        </label>
      </main>
    </div>
  );
}
