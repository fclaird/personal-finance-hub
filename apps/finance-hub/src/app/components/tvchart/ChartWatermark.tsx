/** Large ticker label behind candles. Pointer events and selection stay off so drawing still works. */
export function ChartWatermark({ symbol }: { symbol: string }) {
  const label = symbol.trim().toUpperCase();
  if (!label) return null;
  return (
    <div
      aria-hidden="true"
      data-chart-watermark
      className="pointer-events-none absolute inset-y-0 left-0 z-0 flex items-center justify-center overflow-hidden"
      style={{ userSelect: "none", WebkitUserSelect: "none", right: 72 }}
    >
      <span
        className="max-w-[92%] truncate text-center font-semibold uppercase tracking-[0.2em] text-zinc-100"
        style={{
          opacity: 0.07,
          fontSize: "clamp(3.25rem, 18cqi, 9.5rem)",
          lineHeight: 1,
          userSelect: "none",
          WebkitUserSelect: "none",
        }}
      >
        {label}
      </span>
    </div>
  );
}
