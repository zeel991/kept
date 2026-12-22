import { TopBar } from "../parts/bits";

export const MissingPage = ({ text = "This payment isn't in this browser." }: { text?: string }) => (
  <>
    <TopBar />
    <main className="page">
      <p className="quiet">{text}</p>
    </main>
  </>
);
