import type { PhonePatternAlert } from "@/lib/phoneCharts/protocol";

function money(value: number): string {
  return `$${value.toFixed(2)}`;
}

function pct(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export function PatternAlertCard({
  alert,
  remaining,
  onViewChart,
  onDismissToday,
  onConfirmClose,
}: {
  alert: PhonePatternAlert;
  remaining: number;
  onViewChart: () => void;
  onDismissToday: () => void;
  onConfirmClose: () => void;
}) {
  const bearish = alert.direction === "bearish" || alert.target < alert.breakout;
  return (
    <div
      role="alertdialog"
      data-pattern-book-alert={alert.patternId}
      style={{
        position: "absolute",
        inset: "12px 10px auto",
        zIndex: 40,
        border: "2px solid #fde68a",
        background: "#09090b",
        color: "#fafafa",
        borderRadius: 14,
        padding: 16,
        boxShadow: "0 0 28px rgba(251, 191, 36, 0.5)",
        colorScheme: "dark",
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase", color: "#fde68a" }}>
        Book pattern alert
      </div>
      <h2 style={{ margin: "8px 0 0", fontSize: 26, lineHeight: 1.15 }}>
        {alert.symbol} · {alert.formation}
      </h2>
      <p style={{ margin: "8px 0 0", color: "#f4f4f5" }}>
        {alert.interval === "1wk" ? "Weekly" : "Daily"} · {alert.status} · {bearish ? "Bearish" : "Bullish"}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 12, fontSize: 13 }}>
        <div>
          <div style={{ color: "#d4d4d8", fontSize: 11, textTransform: "uppercase" }}>Breakout</div>
          <div style={{ color: "#fde68a", fontWeight: 700 }}>{money(alert.breakout)}</div>
        </div>
        <div>
          <div style={{ color: "#d4d4d8", fontSize: 11, textTransform: "uppercase" }}>Target</div>
          <div style={{ color: "#6ee7b7", fontWeight: 700 }}>
            {money(alert.target)} ({pct(alert.targetPct)})
          </div>
        </div>
        <div>
          <div style={{ color: "#d4d4d8", fontSize: 11, textTransform: "uppercase" }}>Invalidation</div>
          <div style={{ color: "#fca5a5", fontWeight: 700 }}>{money(alert.invalidation)}</div>
        </div>
      </div>
      {remaining > 1 ? <p style={{ margin: "10px 0 0", color: "#d4d4d8" }}>{remaining - 1} more waiting.</p> : null}
      <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
        <button type="button" onClick={onViewChart} style={{ minHeight: 42, borderRadius: 10, borderColor: "#a5f3fc", background: "#083344" }}>
          View Chart
        </button>
        <button type="button" onClick={onDismissToday} style={{ minHeight: 42, borderRadius: 10 }}>
          Dismiss for today
        </button>
        <button type="button" onClick={onConfirmClose} style={{ minHeight: 42, borderRadius: 10, borderColor: "#fde68a", background: "#451a03" }}>
          Confirm & Close
        </button>
      </div>
    </div>
  );
}
