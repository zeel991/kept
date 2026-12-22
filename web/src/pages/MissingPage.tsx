import { TopBar } from "../parts/bits";

export const MissingPage = ({ text = "There is nothing at this address." }: { text?: string }) => (
  <>
    <TopBar />
    <main className="page">
      <p className="quiet">{text}</p>
    </main>
  </>
);
