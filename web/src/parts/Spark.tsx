const [WIDTH, HEIGHT] = [58, 24];

/** A day of prices, small enough for a list. */
export function Spark({ points }: { points: bigint[] }) {
  if (points.length < 2) return <span />;
  const values = points.map(Number);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const x = (index: number) => ((index / (values.length - 1)) * WIDTH).toFixed(1);
  const y = (value: number) => (2 + (1 - (value - low) / (high - low || 1)) * (HEIGHT - 4)).toFixed(1);
  const path = values.map((value, index) => `${index ? "L" : "M"}${x(index)} ${y(value)}`).join("");
  const isUp = values.at(-1)! >= values[0];
  return (
    <svg className="spark" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true">
      <path d={path} fill="none" stroke={isUp ? "var(--in)" : "var(--loss)"} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
