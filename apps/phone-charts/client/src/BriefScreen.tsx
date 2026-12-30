import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { formatPx } from "@/lib/charts/format";
import { CHANGE_TONE_COLOR, changeTone, formatListChange, sortBookBySize } from "@/lib/charts/symbolList";
import type { PhoneBookRow, PhonePatternAlert, PhonePerformance, PhonePerfPeriod, PhoneSnapshot } from "@/lib/phoneCharts/protocol";
import { phoneReadout } from "@/lib/phoneCharts/readout";

import {
  clipBlurb,
  formatAlpha,
  formatForwardPe,
  formatMarketCap,
  formatPerfPct,
  perfAlpha,
  perfSvgPaths,
  PHONE_PERF_PERIODS,
  relativeNewsTime,
  vsAvgCostPct,
  week52Position,
} from "./briefView";
import {
  bookRiskMarker,
  bookRowVsCost,
  expiringBookOptions,
  formatDeltaShares,
  formatExpiryMd,
  formatPosturePct,
  formatSharePct,
  phoneStrikeLabel,
  postureMixRows,
} from "./householdBrief";
import { drawerDragOffset, drawerShouldDismiss } from "./phoneGestures";

export type PhoneBriefPayload = {
  ok: true;
  symbol: string;
  asOf: string;
  name: string | null;
  sector: string | null;
  industry: string | null;
  summary: string | null;
  fiftyTwoWeekLow: number | null;
  fiftyTwoWeekHigh: number | null;
  marketCap: number | null;
  forwardPe: number | null;
  nextEarningsDate: string | null;
  news: Array<{ title: string; publisher: string | null; link: string; publishedAt: string | null }>;
};

type DrawerView = "blurb" | "snapshot";

export function BriefScreen({
  snapshot,
  performance,
  symbol,
  bookRow,
  now,
  drawerOpen,
  refreshKey = 0,
  alerts = [],
  mutedAlerts = [],
  showMuted = false,
  alertFlash = {},
  onDrawerOpen,
  onPickSymbol,
  onPickAlert,
  onToggleShowMuted,
  onOpenMutePopup,
  onOpenChart,
}: {
  snapshot: PhoneSnapshot | null;
  performance: PhonePerformance | null;
  symbol: string | null;
  bookRow: PhoneBookRow | null;
  now: Date;
  drawerOpen: boolean;
  refreshKey?: number;
  alerts?: readonly PhonePatternAlert[];
  mutedAlerts?: readonly PhonePatternAlert[];
  showMuted?: boolean;
  alertFlash?: Record<string, "bullish" | "bearish" | "neutral">;
  onDrawerOpen: (open: boolean) => void;
  onPickSymbol: (symbol: string) => void;
  onPickAlert?: (alert: PhonePatternAlert) => void;
  onToggleShowMuted?: () => void;
  onOpenMutePopup?: () => void;
  onOpenChart: () => void;
}) {
  const [period, setPeriod] = useState<PhonePerfPeriod>("1D");
  const [brief, setBrief] = useState<PhoneBriefPayload | null>(null);
  const [briefState, setBriefState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [drawerView, setDrawerView] = useState<DrawerView>("blurb");
  const [blurbOpen, setBlurbOpen] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; t: number; lastY: number; lastT: number } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    setDrawerView("blurb");
    setBlurbOpen(false);
    setDragY(0);
    setDragging(false);
  }, [symbol, drawerOpen]);

  function onDrawerPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button") && !target.closest(".drawer-handle")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const nowMs = Date.now();
    drag.current = { y: event.clientY, t: nowMs, lastY: event.clientY, lastT: nowMs };
    dragged.current = false;
    setDragging(true);
  }

  function onDrawerPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current) return;
    const offset = drawerDragOffset(event.clientY - current.y);
    if (offset > 6) dragged.current = true;
    current.lastY = event.clientY;
    current.lastT = Date.now();
    setDragY(offset);
  }

  function onDrawerPointerUp(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current;
    drag.current = null;
    setDragging(false);
    if (!current) return;
    const dy = drawerDragOffset(event.clientY - current.y);
    const dt = Math.max(1, Date.now() - current.t);
    const velocity = dy / dt;
    if (drawerShouldDismiss(dy, velocity)) {
      setDragY(dy);
      onDrawerOpen(false);
      return;
    }
    setDragY(0);
  }

  useEffect(() => {
    if (!symbol) {
      setBrief(null);
      setBriefState("idle");
      return;
    }
    let dead = false;
    setBriefState((current) => (current === "ready" ? current : "loading"));
    fetch(`/api/brief?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<PhoneBriefPayload>;
      })
      .then((body) => {
        if (dead) return;
        setBrief(body);
        setBriefState("ready");
      })
      .catch(() => {
        if (dead) return;
      setBrief(null);
      setBriefState("error");
    });
    return () => {
      dead = true;
    };
  }, [symbol, refreshKey]);

  const slice = performance?.periods[period] ?? null;
  const geom = useMemo(() => (slice ? perfSvgPaths(slice.points) : null), [slice]);
  const bookRows = useMemo(() => sortBookBySize(snapshot?.book ?? []), [snapshot]);
  const watchNames = snapshot?.watchlist ?? [];
  const [watchOpen, setWatchOpen] = useState(false);
  const expiring = useMemo(() => expiringBookOptions(snapshot, now), [snapshot, now]);
  const catalysts = snapshot?.catalysts ?? [];
  const posture = snapshot?.posture ?? null;
  const readout = phoneReadout({ quote: symbol ? snapshot?.quotes?.[symbol] : null, now });
  const tone = changeTone(readout.change.percent);
  const blurb = clipBlurb(brief?.summary);
  const weekLow = brief?.fiftyTwoWeekLow ?? null;
  const weekHigh = brief?.fiftyTwoWeekHigh ?? null;
  const rangeLow = weekLow != null && readout.price != null ? Math.min(weekLow, readout.price) : weekLow;
  const rangeHigh = weekHigh != null && readout.price != null ? Math.max(weekHigh, readout.price) : weekHigh;
  const rangePos = week52Position(readout.price, rangeLow, rangeHigh);
  const vsCost = vsAvgCostPct(readout.price, bookRow?.cost?.price);

  return (
    <div className="brief">
      <div className="brief-scroll">
        {posture ? (
          <section className="posture-bar" data-testid="posture-bar">
            <div className="posture-metrics">
              <div>
                <span className="posture-kicker">Cash</span>
                <strong>{formatPosturePct(posture.liquidCashPct)}</strong>
              </div>
              <div>
                <span className="posture-kicker">Top 3</span>
                <strong>{formatPosturePct(posture.top3ConcentrationPct)}</strong>
              </div>
            </div>
            <div className="posture-mix" aria-label="Household mix">
              {postureMixRows(posture).map((row) => (
                <span key={row.label} className="posture-chip">
                  {row.label} {formatPosturePct(row.pct)}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {expiring.length > 0 || catalysts.length > 0 ? (
          <section className="attention-strip" data-testid="attention-strip">
            {expiring.length > 0 ? (
              <div className="attention-block">
                <h2>Expiring ≤14d</h2>
                <div className="attention-list">
                  {expiring.slice(0, 8).map((item) => (
                    <button
                      key={`${item.symbol}-${item.line.right}-${item.line.price}-${item.line.expiration ?? ""}`}
                      type="button"
                      className={item.itm && item.line.side === "short" ? "attention-chip risk" : "attention-chip"}
                      onClick={() => {
                        onPickSymbol(item.symbol);
                        onDrawerOpen(true);
                      }}
                    >
                      {item.symbol} {phoneStrikeLabel(item.line)} · {item.dte}d
                      {item.itm ? " · ITM" : ""}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {catalysts.length > 0 ? (
              <div className="attention-block">
                <h2>Earnings 14d</h2>
                <div className="attention-list">
                  {catalysts.map((item) => (
                    <button
                      key={`${item.symbol}-${item.date}`}
                      type="button"
                      className="attention-chip"
                      onClick={() => {
                        onPickSymbol(item.symbol);
                        onDrawerOpen(true);
                      }}
                    >
                      {item.symbol} {formatExpiryMd(item.date)}
                      {item.timing ? ` ${item.timing}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        <div className="period-strip" role="tablist" aria-label="Portfolio period">
          {PHONE_PERF_PERIODS.map((item) => {
            const row = performance?.periods[item];
            const itemTone = changeTone(row?.returnPct ?? null);
            const alpha = perfAlpha(row?.returnPct, row?.spyReturnPct);
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={period === item}
                className={period === item ? "period-chip on" : "period-chip"}
                data-testid={`period-${item}`}
                onClick={() => setPeriod(item)}
              >
                <span className="period-id">{item}</span>
                <span className="period-ret" style={{ color: CHANGE_TONE_COLOR[itemTone] }}>
                  {formatPerfPct(row?.returnPct ?? null)}
                </span>
                {alpha != null ? <span className="period-alpha">{formatAlpha(alpha)}</span> : null}
              </button>
            );
          })}
        </div>

        <section className="perf-card" data-testid="perf-chart">
          {!performance ? (
            <p className="brief-empty">Waiting for next Mac sync for portfolio performance</p>
          ) : !geom ? (
            <p className="brief-empty">No indexed curve for {period} yet.</p>
          ) : (
            <>
              <svg className="perf-svg" viewBox={`0 0 ${geom.width} ${geom.height}`} role="img" aria-label={`${period} portfolio percent return`}>
                <line x1="8" x2={geom.width - 8} y1={geom.zeroY} y2={geom.zeroY} className="perf-zero" />
                <path d={geom.area} className="perf-area" />
                {geom.spy ? <path d={geom.spy} className="perf-spy" /> : null}
                <path d={geom.line} className="perf-line" />
                <circle cx={geom.endX} cy={geom.endY} r="3.2" className="perf-end" />
                <text x="8" y="12" className="perf-label">
                  {geom.maxLabel}
                </text>
                <text x="8" y={geom.height - 4} className="perf-label">
                  {geom.minLabel}
                </text>
                <text x={geom.width - 8} y={Math.max(12, geom.zeroY - 4)} textAnchor="end" className="perf-label">
                  0%
                </text>
                <text x={geom.width - 8} y="12" textAnchor="end" className="perf-label">
                  {geom.endLabel}
                </text>
              </svg>
              <div className="perf-legend">
                <span className="port">Portfolio</span>
                {geom.spy ? <span className="spy">SPY</span> : null}
              </div>
            </>
          )}
        </section>

        <section className="tape" data-testid="book-tape">
          <h2>Book</h2>
          {bookRows.length === 0 ? (
            <p className="brief-empty">No book names yet.</p>
          ) : (
            <div className="tape-list">
              {bookRows.map((row) => {
                const quote = snapshot?.quotes?.[row.symbol];
                const changePct =
                  quote?.changePercent != null && Number.isFinite(quote.changePercent) ? quote.changePercent * 100 : null;
                const tone = changeTone(changePct);
                const flash = alertFlash[row.symbol.trim().toUpperCase()];
                const vsCost = bookRowVsCost(row, quote);
                const risk = bookRiskMarker(row, quote, now);
                return (
                  <button
                    key={`book-${row.symbol}`}
                    type="button"
                    className={`${row.symbol === symbol ? "tape-row book-row on" : "tape-row book-row"}${flash ? ` alert-flash-row ${flash}` : ""}`}
                    data-testid={`mover-${row.symbol}`}
                    onClick={() => {
                      onPickSymbol(row.symbol);
                      onDrawerOpen(true);
                    }}
                  >
                    <span className="tape-sym">
                      {flash ? <span className={`pattern-alert-flash alert-dot ${flash}`} aria-hidden="true" /> : null}
                      {row.symbol}
                    </span>
                    <span className="tape-weight">{formatSharePct(row.share)}</span>
                    <span className="tape-cost">{vsCost != null ? formatPerfPct(vsCost) : "—"}</span>
                    <span className={risk?.includes("ITM") ? "tape-risk itm" : "tape-risk"}>{risk ?? ""}</span>
                    <span className="tape-chg" style={{ color: CHANGE_TONE_COLOR[tone] }}>
                      {formatPerfPct(changePct)}
                    </span>
                    <span
                      className={row.netDelta != null && row.netDelta < 0 ? "tape-delta neg" : "tape-delta"}
                      data-testid={`delta-${row.symbol}`}
                    >
                      {formatDeltaShares(row.netDelta)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="tape" data-testid="watch-tape">
          <button
            type="button"
            className="watch-toggle"
            data-testid="watchlist-toggle"
            aria-expanded={watchOpen}
            onClick={() => setWatchOpen((open) => !open)}
          >
            <h2>Watchlist</h2>
            <span className="meta">{watchOpen ? "Hide" : `${watchNames.length}`}</span>
          </button>
          {watchOpen ? (
            watchNames.length === 0 ? (
              <p className="brief-empty">Watchlist is empty.</p>
            ) : (
              <div className="tape-list">
                {watchNames.map((name) => {
                  const quote = snapshot?.quotes?.[name];
                  const changePct =
                    quote?.changePercent != null && Number.isFinite(quote.changePercent) ? quote.changePercent * 100 : null;
                  const tone = changeTone(changePct);
                  const flash = alertFlash[name.trim().toUpperCase()];
                  return (
                    <button
                      key={`watch-${name}`}
                      type="button"
                      className={`${name === symbol ? "tape-row on" : "tape-row"}${flash ? ` alert-flash-row ${flash}` : ""}`}
                      data-testid={`watch-${name}`}
                      onClick={() => {
                        onPickSymbol(name);
                        onDrawerOpen(true);
                      }}
                    >
                      <span className="tape-sym">
                        {flash ? <span className={`pattern-alert-flash alert-dot ${flash}`} aria-hidden="true" /> : null}
                        {name}
                      </span>
                      <span className="tape-bucket">Watch</span>
                      <span className="tape-chg" style={{ color: CHANGE_TONE_COLOR[tone] }}>
                        {formatPerfPct(changePct)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          ) : null}
        </section>

        <section className="tape" data-testid="pattern-alerts">
            <h2>Alerts</h2>
            <div className="tape-list">
              {alerts.length === 0 ? <p className="picker-empty">No live pattern alerts</p> : null}
              {alerts.map((alert) => {
                const tone =
                  alert.direction === "neutral"
                    ? "neutral"
                    : alert.direction === "bearish" || alert.target < alert.breakout
                      ? "bearish"
                      : "bullish";
                return (
                  <button
                    key={alert.patternId}
                    type="button"
                    className={`tape-row alert-row ${tone}`}
                    data-testid={`alert-${alert.symbol}`}
                    onClick={() => {
                      if (onPickAlert) onPickAlert(alert);
                      else {
                        onPickSymbol(alert.symbol);
                        onOpenChart();
                      }
                    }}
                  >
                    <span className="tape-sym">
                      <span className={`pattern-alert-flash alert-dot ${tone}`} aria-hidden="true" />
                      {alert.symbol}
                    </span>
                    <span className="tape-bucket">{alert.formation}</span>
                    <span className="tape-chg">{alert.interval === "1wk" ? "Weekly" : "Daily"}</span>
                  </button>
                );
              })}
              {showMuted
                ? mutedAlerts.map((alert) => (
                    <button
                      key={`muted-${alert.patternId}`}
                      type="button"
                      className="tape-row"
                      onClick={() => {
                        if (onPickAlert) onPickAlert(alert);
                        else {
                          onPickSymbol(alert.symbol);
                          onOpenChart();
                        }
                      }}
                    >
                      <span className="tape-sym">{alert.symbol}</span>
                      <span className="tape-bucket">{alert.formation}</span>
                      <span className="tape-chg">Muted</span>
                    </button>
                  ))
                : null}
              <button type="button" className="tape-row" data-testid="pattern-show-muted" onClick={() => onToggleShowMuted?.()}>
                <span className="tape-sym">{showMuted ? "Hide muted patterns" : "Show muted patterns"}</span>
              </button>
              <button type="button" className="tape-row" data-testid="pattern-mute-manage" onClick={() => onOpenMutePopup?.()}>
                <span className="tape-sym">Manage muted patterns</span>
              </button>
            </div>
          </section>
      </div>

      {drawerOpen && symbol ? (
        <div
          className={dragging ? "drawer dragging" : "drawer settling"}
          data-testid="brief-drawer"
          style={{ transform: `translateY(${dragY}px)` }}
        >
          <div
            className="drawer-handle-row"
            onPointerDown={onDrawerPointerDown}
            onPointerMove={onDrawerPointerMove}
            onPointerUp={onDrawerPointerUp}
            onPointerCancel={onDrawerPointerUp}
          >
            <button
              type="button"
              className="drawer-handle"
              data-testid="drawer-collapse"
              onClick={() => {
                if (dragged.current) return;
                onDrawerOpen(false);
              }}
              aria-label="Collapse ticker drawer"
            />
          </div>
          <div
            className="drawer-head"
            onPointerDown={onDrawerPointerDown}
            onPointerMove={onDrawerPointerMove}
            onPointerUp={onDrawerPointerUp}
            onPointerCancel={onDrawerPointerUp}
          >
            <div>
              <strong>{symbol}</strong>
              <span className="drawer-name">{brief?.name ?? ""}</span>
            </div>
            <div className="drawer-actions">
              <button
                type="button"
                className={drawerView === "snapshot" ? "bubble on" : "bubble"}
                data-testid="drawer-snapshot-toggle"
                aria-pressed={drawerView === "snapshot"}
                onClick={() => setDrawerView((current) => (current === "snapshot" ? "blurb" : "snapshot"))}
              >
                Snapshot
              </button>
              <button type="button" className="bubble" data-testid="open-chart" onClick={onOpenChart}>
                Open chart
              </button>
            </div>
          </div>
          <div className="drawer-quote">
            {readout.price != null ? <span className="px">{formatPx(readout.price)}</span> : null}
            {readout.change.percent != null ? (
              <span className="chg" style={{ color: CHANGE_TONE_COLOR[tone] }}>
                {formatListChange(readout.change, "percent")}
              </span>
            ) : null}
          </div>
          {drawerView === "blurb" ? (
            <div className="drawer-body">
              <section className="blurb-card">
                {briefState === "loading" ? <p className="brief-empty">Loading company brief…</p> : null}
                {briefState === "error" ? <p className="brief-empty">Brief unavailable right now.</p> : null}
                {blurb.short ? (
                  <>
                    <p>{blurbOpen || !blurb.long ? (brief?.summary ?? blurb.short) : blurb.short}</p>
                    {blurb.long ? (
                      <button type="button" className="text-btn" onClick={() => setBlurbOpen((open) => !open)}>
                        {blurbOpen ? "Show less" : "More"}
                      </button>
                    ) : null}
                  </>
                ) : briefState === "ready" ? (
                  <p className="brief-empty">No company summary available.</p>
                ) : null}
              </section>
              <section className="news-list" data-testid="brief-news">
                <h2>News</h2>
                {(brief?.news ?? []).length === 0 ? (
                  <p className="brief-empty">{briefState === "loading" ? "" : "No recent headlines."}</p>
                ) : (
                  (brief?.news ?? []).slice(0, 6).map((item) => (
                    <a key={item.link} className="news-row" href={item.link} target="_blank" rel="noopener noreferrer">
                      <span className="news-title">{item.title}</span>
                      <span className="news-meta">
                        {item.publisher ?? "News"}
                        {item.publishedAt ? ` · ${relativeNewsTime(item.publishedAt, now.getTime())}` : ""}
                      </span>
                    </a>
                  ))
                )}
              </section>
            </div>
          ) : (
            <div className="drawer-body" data-testid="company-snapshot">
              <div className="tag-row">
                {brief?.sector ? <span className="tag">{brief.sector}</span> : null}
                {brief?.industry ? <span className="tag">{brief.industry}</span> : null}
              </div>
              {rangePos != null ? (
                <div className="range">
                  <div className="range-labels">
                    <span>{formatPx(brief?.fiftyTwoWeekLow)}</span>
                    <span>52-week</span>
                    <span>{formatPx(brief?.fiftyTwoWeekHigh)}</span>
                  </div>
                  <div className="range-bar">
                    <span className="range-mark" style={{ left: `${rangePos * 100}%` }} />
                  </div>
                </div>
              ) : null}
              <dl className="stat-grid">
                <div>
                  <dt>Mkt cap</dt>
                  <dd>{formatMarketCap(brief?.marketCap)}</dd>
                </div>
                <div>
                  <dt>Fwd P/E</dt>
                  <dd>{formatForwardPe(brief?.forwardPe)}</dd>
                </div>
                <div>
                  <dt>Earnings</dt>
                  <dd>{brief?.nextEarningsDate ?? "—"}</dd>
                </div>
                <div>
                  <dt>Book</dt>
                  <dd>
                    {bookRow
                      ? `${formatSharePct(bookRow.share)}${vsCost != null ? ` · ${formatPerfPct(vsCost)} vs cost` : ""}`
                      : "Not held"}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      ) : symbol ? (
        <button type="button" className="drawer-peek" data-testid="drawer-open" onClick={() => onDrawerOpen(true)}>
          {symbol} brief
        </button>
      ) : null}
    </div>
  );
}
