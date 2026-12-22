import xlm from "../images/xlm.svg";

const files = import.meta.glob<string>("../images/markets/*.svg", { eager: true, query: "?url", import: "default" });
const urls: Record<string, string> = { XLM: xlm };
for (const [path, url] of Object.entries(files)) urls[path.split("/").at(-1)!.replace(".svg", "").toUpperCase()] = url;

export const MarketIcon = ({ symbol, size = 44 }: { symbol: string; size?: number }) => (
  <img className="coin" src={urls[symbol]} width={size} height={size} alt="" />
);
