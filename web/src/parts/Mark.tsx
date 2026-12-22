// The logo: a p with a dot, which is also the first letter of the name.

export const Mark = () => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M24 95V42A28 28 0 1 1 52 70H40" fill="none" stroke="currentColor" strokeWidth="14" />
    <circle cx="52" cy="42" r="10.5" fill="currentColor" />
  </svg>
);

export const Wordmark = ({ size }: { size: number }) => (
  <span className="wordmark" style={{ fontSize: size }} role="img" aria-label="Pata">
    <svg viewBox="17 0 70 100" aria-hidden="true">
      <path d="M25.5 95V42A26.5 26.5 0 1 1 52 68.5H40" fill="none" stroke="currentColor" strokeWidth="17" />
      <circle cx="52" cy="42" r="9" fill="currentColor" />
    </svg>
    ata
  </span>
);

/** The mark, drawn around itself as fine lines. */
export function Lines({ x, y }: { x: number; y: number }) {
  const lines = Array.from({ length: 22 }, (_, i) => {
    const r = 30 + i * 15;
    return (
      <path
        key={r}
        d={`M${x - r} ${y + 900}V${y}A${r} ${r} 0 1 1 ${x} ${y + r}H${x - r * 0.42}`}
        strokeOpacity={0.17 * (1 - i / 22) ** 1.15}
      />
    );
  });
  return (
    <svg className="lines" viewBox="0 0 390 420" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
      {lines}
    </svg>
  );
}
