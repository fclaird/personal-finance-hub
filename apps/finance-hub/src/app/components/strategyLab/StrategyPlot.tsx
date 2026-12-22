"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatSignedUsd2 } from "@/lib/format";
import { assignLabelLanes, breakevenReadout } from "@/lib/strategyLab/chartLabels";
import { seriesReactKey, structureDisplayNames } from "@/lib/strategyLab/displayNames";
import {
  crossoverCallouts,
  isPlottableStructure,
  samplePnl,
  stockHorizonId,
  type ChartChrome,
  type CurveView,
  type ProfitCrossover,
} from "@/lib/strategyLab/chartDisplay";
import {
  boxZoomView,
  clampView,
  paddedPriceSpan,
  panView,
  profitSideSpan,
  profitRegionY,
  sameView,
  ySpanForX,
  zoomAroundCursor,
  type ChartPoint,
  type ChartView,
} from "@/lib/strategyLab/chartView";
import { capitalExpiryPnl, type ExpiryBoard, type ExpiryZone, type LabEvaluation, type PricedStructure } from "@/lib/strategyLab/lab";
import { LAB_PALETTE, seriesColor } from "@/lib/strategyLab/palette";
import {
  dollarEdgeVsStock,
  formatStockEdge,
  plottedStockPnl,
  stockBenchmarkView,
  type StockBenchmarkBasis,
  type StockBenchmarkView,
} from "@/lib/strategyLab/stockBenchmark";

export type ChartRow = { spot: number; stock?: number } & Record<string, number | undefined>;

export type PlotYLine = { readonly key: string; readonly y: number; readonly label: string };
export type PlotXLine = {
  readonly key: string;
  readonly x: number;
  readonly label: string;
  readonly color?: string;
  /** Peak value. Drawn as a dot. `readout` is listed under the chart instead of on the line. */
  readonly y?: number;
  readonly readout?: string;
};

export type ChartSize = "fit" | "large" | "huge";

/** Plot box only. Fit stays inside a laptop viewport; Large and Huge stay capped. */
export const CHART_SIZE_HEIGHT: Record<ChartSize, string> = {
  fit: "clamp(420px, 70vh, 900px)",
  large: "clamp(520px, 85vh, 1100px)",
  huge: "clamp(640px, 100vh, 1400px)",
};

const SIZE_LABEL: Record<ChartSize, string> = { fit: "Fit", large: "Large", huge: "Huge" };

export const CHART_ENGAGE_HINT = "Scroll to zoom, drag to pan, Esc or click outside to release";

const CHART_BOX_STYLE = {
  width: "100%",
  maxWidth: "100%",
  minWidth: 0,
  boxSizing: "border-box" as const,
};

type PlotDrag = {
  kind: "hand" | "box";
  pointerId: number;
  startX: number;
  startY: number;
  origin: ChartView;
  grid: DOMRect;
  plot: DOMRect;
};

function money(n: number | undefined | null, mask: boolean): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return formatSignedUsd2(n, { mask });
}

function spotText(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** 1/2/5 × 10^n ticks that bracket the data. */
export function niceAxis(lo: number, hi: number, target = 6): { domain: [number, number]; ticks: number[] } {
  if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { domain: [lo - 1, hi + 1], ticks: [lo - 1, 0, hi + 1] };
  }
  const rough = (hi - lo) / target;
  const pow = 10 ** Math.floor(Math.log10(Math.max(rough, 1e-9)));
  const err = rough / pow;
  const mult = err <= 1 ? 1 : err <= 2 ? 2 : err <= 5 ? 5 : 10;
  const step = mult * pow;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const count = Math.max(1, Math.round((end - start) / step));
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) ticks.push(Math.round((start + i * step) * 1e8) / 1e8);
  return { domain: [ticks[0]!, ticks[ticks.length - 1]!], ticks };
}

function ChartTip({
  active,
  payload,
  mask,
  structures,
  names,
  expiryBlock = true,
  seriesOrder = false,
  stockView,
  focusedKey,
  curves,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; dataKey?: string | number; value?: number; color?: string; payload?: ChartRow }>;
  mask: boolean;
  structures: readonly PricedStructure[];
  names: ReadonlyMap<string, string>;
  expiryBlock?: boolean;
  /** Keep Today through Expiry in ramp order. Value order puts the largest P&L first. */
  seriesOrder?: boolean;
  stockView?: StockBenchmarkView | null;
  focusedKey?: string | null;
  curves?: readonly CurveView[];
}) {
  if (!active || !payload?.length) return null;
  const spot = payload[0]?.payload?.spot;
  const rows = seriesOrder ? [...payload] : [...payload].sort((a, b) => {
    const left = typeof a.value === "number" && Number.isFinite(a.value) ? a.value : Number.NEGATIVE_INFINITY;
    const right = typeof b.value === "number" && Number.isFinite(b.value) ? b.value : Number.NEGATIVE_INFINITY;
    return right - left;
  });
  const stockPnl = payload.find((item) => item.dataKey === "stock")?.value;
  const edgeCurve =
    (focusedKey ? curves?.find((curve) => curve.key === focusedKey) : null) ??
    curves?.find((curve) => payload.some((item) => item.dataKey === curve.key)) ??
    null;
  const edgePnl = edgeCurve ? payload.find((item) => item.dataKey === edgeCurve.key)?.value : undefined;
  const showEdge =
    stockView != null &&
    typeof stockPnl === "number" &&
    Number.isFinite(stockPnl) &&
    typeof edgePnl === "number" &&
    Number.isFinite(edgePnl);
  return (
    <div className="max-w-xs rounded-md border border-zinc-500 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 shadow-lg">
      <div className="tabular-nums text-zinc-50">Spot {spot != null ? spot.toFixed(2) : ""}</div>
      {stockView ? <div className="tabular-nums text-zinc-300">{stockView.label}</div> : null}
      {rows.map((item, index) => (
        <div key={seriesReactKey(item, index)} className="tabular-nums" style={{ color: item.color }}>
          {item.name} {money(typeof item.value === "number" ? item.value : undefined, mask)}
        </div>
      ))}
      {showEdge && edgeCurve ? (
        <div className="mt-1 tabular-nums text-zinc-100">
          {edgeCurve.name} {formatStockEdge(dollarEdgeVsStock(edgePnl, stockPnl), mask)}
        </div>
      ) : null}
      {expiryBlock && spot != null ? (
        <div className="mt-1 border-t border-zinc-600 pt-1">
          <div className="text-zinc-300">At expiry</div>
          {structures.map((row) => (
            <div key={row.spec.id} className="tabular-nums" style={{ color: seriesColor(row.spec.slot) }}>
              {names.get(row.spec.id) ?? row.spec.label} {money(capitalExpiryPnl(row, spot), mask)}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Swatch({ color, width, dash }: { color: string; width: number; dash?: string }) {
  return (
    <svg width="28" height="10" aria-hidden className="shrink-0">
      <line x1="0" y1="5" x2="28" y2="5" stroke={color} strokeWidth={Math.min(width, 4)} strokeDasharray={dash} strokeLinecap="round" />
    </svg>
  );
}

function NavButton({ label, pressed, onClick }: { label: string; pressed?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-semibold ${
        pressed ? "bg-zinc-100 text-zinc-950" : "border border-zinc-500 text-zinc-100 hover:border-zinc-200"
      }`}
    >
      {label}
    </button>
  );
}

export function StrategyPlot({
  title,
  metric,
  subtitle,
  evaluation,
  priced,
  curves,
  chrome,
  masked,
  whatIfSpot,
  view,
  onView,
  onHome,
  onFullRange,
  profitCrossovers = [],
  focusedKey,
  onFocus,
  useLook,
  rows: rowsOverride,
  formatY,
  tooltip,
  stepKeys,
  yLines = [],
  xLines = [],
  header,
  footer,
  annotate = true,
  showExpiryTip = true,
  tipSeriesOrder = false,
  forceStrikes = false,
  stockName,
  role = "pnl",
  chartSize = "fit",
  onChartSize,
  stockBasis = "capital",
  stockFocusId = null,
  stockOptionsOnly = false,
  pnlAdjust,
}: {
  title: string;
  metric: string;
  subtitle?: string;
  evaluation: LabEvaluation;
  priced: readonly PricedStructure[];
  curves: readonly CurveView[];
  chrome: ChartChrome;
  masked: boolean;
  whatIfSpot: number | null;
  view: ChartView | null;
  onView: (next: ChartView | null) => void;
  onHome: (next: ChartView, limits: ChartView) => void;
  onFullRange?: () => void;
  /** Profit-side crossings. When present, the opening view and Reset view fit them. */
  profitCrossovers?: readonly ProfitCrossover[];
  focusedKey: string | null;
  onFocus: (key: string | null) => void;
  useLook: boolean;
  rows?: readonly ChartRow[];
  formatY?: (value: number) => string;
  tooltip?: ReactElement;
  stepKeys?: ReadonlySet<string>;
  yLines?: readonly PlotYLine[];
  xLines?: readonly PlotXLine[];
  header?: ReactNode;
  footer?: ReactNode;
  annotate?: boolean;
  /** Waterfall already draws expiry as its own curve, so the tooltip skips the extra expiry block. */
  showExpiryTip?: boolean;
  /** Waterfall hover lists dates from early to late. */
  tipSeriesOrder?: boolean;
  forceStrikes?: boolean;
  stockName?: string;
  role?: "pnl" | "delta";
  chartSize?: ChartSize;
  onChartSize?: (size: ChartSize) => void;
  /** Session-only. Capital is the sized stock line. Hundred is 100 shares, the synthetic scale. */
  stockBasis?: StockBenchmarkBasis;
  /** Focused structure whose deployed dollars size the 100% stock line in per-package mode. */
  stockFocusId?: string | null;
  /** Options-only waterfall: size 100% stock to the options capital, not the shares beside them. */
  stockOptionsOnly?: boolean;
  /** Remap plotted P&L. Does not change the stored curves or the scenario. */
  pnlAdjust?: (curve: CurveView, spot: number, pnl: number) => number;
}) {
  const stockView = useMemo(
    () =>
      stockBenchmarkView(evaluation, {
        basis: stockBasis,
        focusStructureId: stockFocusId,
        optionsOnly: stockOptionsOnly,
      }),
    [evaluation, stockBasis, stockFocusId, stockOptionsOnly],
  );
  const rows = useMemo(
    () => rowsOverride ?? buildChartRows(evaluation, curves, chrome.showStock, stockView, pnlAdjust),
    [rowsOverride, evaluation, curves, chrome.showStock, stockView, pnlAdjust],
  );
  const frame = useMemo(
    () => chartFrame(rows, curves, evaluation.spotWindow, chrome.yAxis, profitCrossovers, role === "pnl" ? "profit" : "data", evaluation.spot),
    [rows, curves, evaluation.spotWindow, chrome.yAxis, profitCrossovers, role, evaluation.spot],
  );
  useEffect(() => {
    onHome(frame.home, frame.limits);
  }, [frame.home, frame.limits, onHome]);

  const shown = view ?? frame.home;
  const shownRef = useRef(shown);
  const limitsRef = useRef(frame.limits);
  const onViewRef = useRef(onView);
  useLayoutEffect(() => {
    shownRef.current = shown;
    limitsRef.current = frame.limits;
    onViewRef.current = onView;
  }, [shown, frame.limits, onView]);
  const plotRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const dragRef = useRef<PlotDrag | null>(null);
  const [tool, setTool] = useState<"hand" | "box">("hand");
  const [dragging, setDragging] = useState(false);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [engaged, setEngaged] = useState(false);
  const [plotPx, setPlotPx] = useState({ width: 0, height: 0 });
  const plotReady = rows.length > 0 && curves.length > 0;

  useLayoutEffect(() => {
    const node = plotRef.current;
    if (!node) return;
    const measure = () => {
      const width = Math.floor(node.clientWidth);
      const height = Math.floor(node.clientHeight);
      setPlotPx((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [plotReady, chartSize]);

  useEffect(() => {
    const node = plotRef.current;
    if (!node || !engaged) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const geometry = plotGeometry(node);
      const current = shownRef.current;
      if (!geometry || !current) return;
      const cursor = pointToData(event.clientX, event.clientY, geometry.grid, current);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
      const factor = Math.exp(-event.deltaY * unit * 0.0012);
      const next = zoomAroundCursor(current, cursor, factor, limitsRef.current);
      shownRef.current = next;
      onViewRef.current(next);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [plotReady, engaged]);

  useEffect(() => {
    if (!engaged) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = sectionRef.current;
      if (!root || !(event.target instanceof Node) || root.contains(event.target)) return;
      setEngaged(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      setEngaged(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [engaged]);

  const displayNames = useMemo(
    () => structureDisplayNames(evaluation.structures.map((row) => ({ id: row.spec.id, label: row.spec.label }))),
    [evaluation],
  );
  const readoutSpot = whatIfSpot ?? evaluation.spot;
  const marked = priced.filter((row) => curves.some((curve) => curve.structureId === row.spec.id));
  const callouts = (
    annotate && chrome.showCrossovers ? crossoverCallouts(evaluation, curves, { min: shown.xMin, max: shown.xMax }) : []
  ).filter((callout) => {
    const y = calloutY(priced, curves, callout.horizonId, callout.structureId, callout.spot);
    return y != null && y >= shown.yMin && y <= shown.yMax;
  });
  const zones = annotate && chrome.showZones ? zoneBands(evaluation, curves, shown.xMin, shown.xMax) : [];
  const inX = (spot: number) => spot >= shown.xMin - 1e-8 && spot <= shown.xMax + 1e-8;
  const inY = (y: number) => y >= shown.yMin - 1e-6 && y <= shown.yMax + 1e-6;
  const strikeSpots =
    chrome.showStrikes || forceStrikes
      ? [...new Set(marked.flatMap((row) => row.legs.map((leg) => leg.strike)).filter((strike): strike is number => strike != null))].filter(inX).sort((a, b) => a - b)
      : [];
  const breakevens =
    annotate && chrome.showBreakevens
      ? marked.flatMap((row) => row.risk.breakevens.filter(inX).map((spot) => ({ spot, id: row.spec.id, color: seriesColor(row.spec.slot) })))
      : [];
  const builtIn = rowsOverride == null;
  const stockId = builtIn && chrome.showStock ? stockHorizonId(evaluation, curves) : null;
  const stock = stockId ? evaluation.stock.find((series) => series.horizonId === stockId) : undefined;
  const showStockLine = builtIn ? Boolean(stock) : rows.some((row) => typeof row.stock === "number");
  const stockLabel = stockName ?? stockView.label;
  const yTicks = niceAxis(shown.yMin, shown.yMax).ticks.filter((tick) => tick >= shown.yMin - 1e-6 && tick <= shown.yMax + 1e-6);
  const formatTick = (value: number) => (formatY ? formatY(value) : masked ? "XXXXX" : formatSignedUsd2(value));
  const xSpan = shown.xMax - shown.xMin;
  const ySpan = shown.yMax - shown.yMin;
  const xToPx = (x: number) => (plotPx.width > 0 && xSpan > 0 ? ((x - shown.xMin) / xSpan) * plotPx.width : 0);
  const yToPx = (y: number) => (plotPx.height > 0 && ySpan > 0 ? ((shown.yMax - y) / ySpan) * plotPx.height : 0);
  const pxToY = plotPx.height > 0 && ySpan > 0 ? ySpan / plotPx.height : 0;
  const textWidth = (text: string) => Math.max(36, text.length * 7.2);
  const topLabels = xLines
    .filter((line) => inX(line.x) && line.readout == null)
    .map((line) => ({ id: line.key, x: line.x, text: line.label, color: line.color ?? LAB_PALETTE.axis }));
  if (inX(evaluation.spot)) topLabels.push({ id: "spot", x: evaluation.spot, text: "Spot", color: LAB_PALETTE.spot });
  if (whatIfSpot != null && Math.abs(whatIfSpot - evaluation.spot) > 0.05 && inX(whatIfSpot)) {
    topLabels.push({ id: "what-if", x: whatIfSpot, text: "What-if", color: LAB_PALETTE.whatIf });
  }
  const topPlace = new Map(
    assignLabelLanes(
      topLabels.map((item) => {
        const left = xToPx(item.x);
        return { id: item.id, left, right: left + textWidth(item.text), top: 0, bottom: 16, shift: 16 };
      }),
      5,
    ).map((item) => [item.id, item]),
  );
  const calloutPlace = new Map(
    assignLabelLanes(
      callouts.map((callout) => {
        const y = calloutY(priced, curves, callout.horizonId, callout.structureId, callout.spot) ?? shown.yMin;
        const cx = xToPx(callout.spot);
        const cy = yToPx(y);
        return { id: `${callout.horizonId}-${callout.n}`, left: cx - 12, right: cx + 12, top: cy - 12, bottom: cy + 12, shift: -16 };
      }),
      5,
    ).map((item) => [item.id, item]),
  );
  const breakevenPlace = new Map(
    assignLabelLanes(
      breakevens.map((mark) => {
        const cx = xToPx(mark.spot);
        const cy = yToPx(0);
        return { id: `${mark.id}@${mark.spot}`, left: cx - 7, right: cx + 7, top: cy - 7, bottom: cy + 7, shift: -12 };
      }),
      8,
    ).map((item) => [item.id, item]),
  );
  const yPlace = new Map(
    assignLabelLanes(
      yLines.filter((line) => inY(line.y)).map((line) => {
        const cy = yToPx(line.y);
        const width = textWidth(line.label);
        const right = plotPx.width > 0 ? plotPx.width : width;
        return { id: line.key, left: right - width, right, top: cy - 16, bottom: cy, shift: 16 };
      }),
      4,
    ).map((item) => [item.id, item]),
  );

  const zoomBy = (factor: number) => {
    const cursor = { x: (shown.xMin + shown.xMax) / 2, y: (shown.yMin + shown.yMax) / 2 };
    onView(zoomAroundCursor(shown, cursor, factor, frame.limits));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!engaged || event.button !== 0) return;
    const node = plotRef.current;
    const geometry = node ? plotGeometry(node) : null;
    if (!geometry) return;
    node?.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind: tool,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: shown,
      grid: geometry.grid,
      plot: geometry.plot,
    };
    setDragging(true);
    if (tool === "box") setBox({ left: event.clientX - geometry.plot.left, top: event.clientY - geometry.plot.top, width: 0, height: 0 });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.kind === "hand") {
      const dxPx = event.clientX - drag.startX;
      const dyPx = event.clientY - drag.startY;
      if (Math.hypot(dxPx, dyPx) < 3) return;
      const dx = -(dxPx / drag.grid.width) * (drag.origin.xMax - drag.origin.xMin);
      const dy = (dyPx / drag.grid.height) * (drag.origin.yMax - drag.origin.yMin);
      onView(panView(drag.origin, dx, dy, limitsRef.current));
      return;
    }
    setBox({
      left: Math.min(event.clientX, drag.startX) - drag.plot.left,
      top: Math.min(event.clientY, drag.startY) - drag.plot.top,
      width: Math.abs(event.clientX - drag.startX),
      height: Math.abs(event.clientY - drag.startY),
    });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    setBox(null);
    if (drag.kind !== "box") return;
    const width = Math.abs(event.clientX - drag.startX);
    const height = Math.abs(event.clientY - drag.startY);
    if (width < 8 || height < 8) return;
    const next = boxZoomView(
      pointToData(drag.startX, drag.startY, drag.grid, drag.origin),
      pointToData(event.clientX, event.clientY, drag.grid, drag.origin),
      limitsRef.current,
    );
    if (next) onView(next);
  };

  if (!plotReady) {
    return (
      <section className="box-border w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-600 bg-zinc-950 p-3 text-sm text-zinc-300" style={CHART_BOX_STYLE} data-chart-role={role}>
        {title ? <p className="text-base font-semibold text-zinc-100">{title}</p> : null}
        <p className="mt-2">Nothing to draw until a package fits and a date is on.</p>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      className={`box-border w-full min-w-0 max-w-full overflow-hidden rounded-xl bg-zinc-950 p-3 text-zinc-100 ${
        engaged ? "border-2 border-cyan-300" : "border border-zinc-600"
      }`}
      style={CHART_BOX_STYLE}
      data-chart-layout="single"
      data-chart-role={role}
      data-chart-size={chartSize}
      data-chart-engaged={engaged ? "true" : "false"}
      data-chart-range={view == null ? (profitCrossovers.length > 0 ? "profit" : "home") : sameView(view, frame.limits) ? "full" : "custom"}
      aria-label={title}
    >
      <div className="mb-2 flex min-w-0 flex-wrap items-center gap-1.5" role="toolbar" aria-label="Chart navigation">
        <NavButton label="Interact" pressed={engaged} onClick={() => setEngaged((on) => !on)} />
        <NavButton label="Hand" pressed={tool === "hand"} onClick={() => setTool("hand")} />
        <NavButton label="Box zoom" pressed={tool === "box"} onClick={() => setTool("box")} />
        <NavButton label="Zoom in" onClick={() => zoomBy(1.25)} />
        <NavButton label="Zoom out" onClick={() => zoomBy(0.8)} />
        <NavButton label="Reset view" onClick={() => onView(null)} />
        <NavButton label="Show full range" onClick={() => (onFullRange ? onFullRange() : onView(frame.limits))} />
        {onChartSize ? (
          <div className="flex gap-1" role="group" aria-label="Chart size">
            {(Object.keys(SIZE_LABEL) as ChartSize[]).map((size) => (
              <NavButton key={size} label={SIZE_LABEL[size]} pressed={chartSize === size} onClick={() => onChartSize(size)} />
            ))}
          </div>
        ) : null}
        <span className="text-xs tabular-nums text-zinc-300">
          Visible price {spotText(shown.xMin)}–{spotText(shown.xMax)}
        </span>
      </div>
      <p className={`mb-2 text-xs ${engaged ? "font-semibold text-cyan-200" : "text-zinc-400"}`} data-chart-hint={engaged ? "active" : "idle"}>
        {engaged ? CHART_ENGAGE_HINT : "Wheel and touch scroll the page. Click the chart or Interact to zoom."}
      </p>
      {title ? <p className="mb-1 text-base font-semibold text-zinc-100">{title}</p> : null}
      {metric ? <p className="mb-2 text-sm text-zinc-300">{metric}</p> : null}
      {subtitle ? <p className="mb-2 text-xs text-zinc-300">{subtitle}</p> : null}
      {header ? <div className="mb-2">{header}</div> : null}
      <div
        ref={plotRef}
        data-chart-plot=""
        className={`relative box-border w-full min-w-0 max-w-full overflow-hidden select-none ${
          !engaged ? "cursor-pointer" : tool === "box" ? "cursor-crosshair" : dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        style={{
          ...CHART_BOX_STYLE,
          height: CHART_SIZE_HEIGHT[chartSize],
          touchAction: engaged ? "none" : "auto",
          overscrollBehavior: engaged ? "contain" : "auto",
        }}
        onClick={() => {
          if (!engaged) setEngaged(true);
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {plotPx.width > 0 && plotPx.height > 0 ? (
          <div className="absolute inset-0 overflow-hidden" style={{ width: plotPx.width, height: plotPx.height, maxWidth: "100%" }}>
          <ComposedChart
            data={rows as ChartRow[]}
            width={plotPx.width}
            height={plotPx.height}
            style={{ width: plotPx.width, height: plotPx.height, maxWidth: "100%", boxSizing: "border-box" }}
            margin={{ top: 16, right: 16, left: 8, bottom: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={LAB_PALETTE.grid} />
            <XAxis
              dataKey="spot"
              type="number"
              domain={[shown.xMin, shown.xMax]}
              tickFormatter={(value: number) => value.toFixed(0)}
              allowDataOverflow
              tick={{ fill: LAB_PALETTE.axis, fontSize: 13 }}
              axisLine={{ stroke: LAB_PALETTE.axisLine }}
              tickLine={{ stroke: LAB_PALETTE.axisLine }}
            />
            <YAxis
              domain={[shown.yMin, shown.yMax]}
              ticks={yTicks.length > 1 ? yTicks : undefined}
              tickFormatter={formatTick}
              width={formatY ? 108 : 96}
              allowDataOverflow
              tick={{ fill: LAB_PALETTE.axis, fontSize: 13 }}
              axisLine={{ stroke: LAB_PALETTE.axisLine }}
              tickLine={{ stroke: LAB_PALETTE.axisLine }}
            />
            <Tooltip
              content={
                tooltip ?? (
                  <ChartTip
                    mask={masked}
                    structures={marked}
                    names={displayNames}
                    expiryBlock={showExpiryTip}
                    seriesOrder={tipSeriesOrder}
                    stockView={role === "pnl" && showStockLine ? stockView : null}
                    focusedKey={focusedKey}
                    curves={curves}
                  />
                )
              }
              cursor={{ stroke: LAB_PALETTE.spot, strokeWidth: 1.5 }}
            />
            {zones.map((zone) => (
              <ReferenceArea key={zone.key} x1={zone.x1} x2={zone.x2} fill={zone.color} fillOpacity={LAB_PALETTE.zoneOpacity} strokeOpacity={0} />
            ))}
            {strikeSpots.map((strike) => (
              <ReferenceLine key={strike} x={strike} stroke={LAB_PALETTE.strike} strokeWidth={1} strokeDasharray="3 3" />
            ))}
            {xLines
              .filter((line) => inX(line.x) && line.readout == null)
              .map((line) => {
                const place = topPlace.get(line.key);
                return (
                  <ReferenceLine
                    key={line.key}
                    x={line.x}
                    stroke={line.color ?? LAB_PALETTE.axis}
                    strokeWidth={1.5}
                    strokeDasharray="2 3"
                    label={place?.hidden ? undefined : topLaneLabel(line.label, line.color ?? LAB_PALETTE.axis, place?.lane ?? 0)}
                  />
                );
              })}
            {callouts.map((callout) => {
              const y = calloutY(priced, curves, callout.horizonId, callout.structureId, callout.spot);
              if (y == null) return null;
              const color = curves.find((curve) => curve.structureId === callout.structureId && curve.horizonId === callout.horizonId)?.color ?? LAB_PALETTE.axis;
              const place = calloutPlace.get(`${callout.horizonId}-${callout.n}`);
              return (
                <ReferenceDot
                  key={`${callout.horizonId}-${callout.n}`}
                  x={callout.spot}
                  y={y}
                  r={10}
                  fill={color}
                  stroke={LAB_PALETTE.dotStroke}
                  strokeWidth={1.5}
                  label={place?.hidden ? undefined : calloutLaneLabel(String(callout.n), color, place?.lane ?? 0)}
                />
              );
            })}
            {breakevens.map((mark) => {
              const place = breakevenPlace.get(`${mark.id}@${mark.spot}`);
              if (place?.hidden) return null;
              return (
                <ReferenceDot
                  key={`${mark.id}-${mark.spot}`}
                  x={mark.spot}
                  y={(place?.lane ?? 0) * 12 * pxToY}
                  r={4}
                  fill={mark.color}
                  stroke={LAB_PALETTE.dotStroke}
                  strokeWidth={1}
                />
              );
            })}
            <ReferenceLine y={0} stroke={LAB_PALETTE.zero} strokeWidth={1.5} />
            {yLines.filter((line) => inY(line.y)).map((line) => {
              const place = yPlace.get(line.key);
              return (
                <ReferenceLine
                  key={line.key}
                  y={line.y}
                  stroke={LAB_PALETTE.axis}
                  strokeWidth={1.25}
                  strokeDasharray="1 4"
                  label={place?.hidden ? undefined : rightLaneLabel(line.label, LAB_PALETTE.axis, place?.lane ?? 0)}
                />
              );
            })}
            {inX(evaluation.spot) ? (
              <ReferenceLine
                x={evaluation.spot}
                stroke={LAB_PALETTE.spot}
                strokeWidth={2}
                strokeDasharray="5 5"
                label={topPlace.get("spot")?.hidden ? undefined : topLaneLabel("Spot", LAB_PALETTE.spot, topPlace.get("spot")?.lane ?? 0)}
              />
            ) : null}
            {whatIfSpot != null && Math.abs(whatIfSpot - evaluation.spot) > 0.05 && inX(whatIfSpot) ? (
              <ReferenceLine
                x={whatIfSpot}
                stroke={LAB_PALETTE.whatIf}
                strokeWidth={2}
                strokeDasharray="2 2"
                label={topPlace.get("what-if")?.hidden ? undefined : topLaneLabel("What-if", LAB_PALETTE.whatIf, topPlace.get("what-if")?.lane ?? 0)}
              />
            ) : null}
            {curves.map((curve) => (
              <Line
                key={curve.key}
                type={stepKeys?.has(curve.key) ? "stepAfter" : "linear"}
                dataKey={curve.key}
                name={curve.name}
                stroke={curve.color}
                strokeDasharray={curve.dash}
                strokeOpacity={!useLook || focusedKey == null || focusedKey === curve.key ? 1 : chrome.dimOpacity}
                dot={false}
                strokeWidth={curve.width}
                isAnimationActive={false}
                connectNulls={false}
              />
            ))}
            {showStockLine ? (
              <Line
                type="linear"
                dataKey="stock"
                name={stockLabel}
                stroke={LAB_PALETTE.stock}
                strokeDasharray="6 4"
                dot={false}
                strokeWidth={LAB_PALETTE.stockLine}
                isAnimationActive={false}
                connectNulls={false}
              />
            ) : null}
            {xLines
              .filter((line) => line.y != null && inX(line.x) && inY(line.y))
              .map((line) => (
                <ReferenceDot
                  key={`${line.key}-peak`}
                  x={line.x}
                  y={line.y}
                  r={5}
                  fill={line.color ?? LAB_PALETTE.axis}
                  stroke={LAB_PALETTE.dotStroke}
                  strokeWidth={1.5}
                />
              ))}
          </ComposedChart>
          </div>
        ) : null}
        {box && box.width > 0 && box.height > 0 ? (
          <div
            className="pointer-events-none absolute z-20 border border-zinc-100 bg-zinc-100/15"
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          />
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Legend">
        {curves.map((curve) => {
          const focused = focusedKey === curve.key;
          const dimmed = useLook && focusedKey != null && !focused;
          return (
            <button
              key={curve.key}
              type="button"
              aria-pressed={focused}
              onClick={() => onFocus(focused ? null : curve.key)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100"
              style={{ opacity: dimmed ? chrome.dimOpacity : 1 }}
            >
              <Swatch color={curve.color} width={curve.width} dash={curve.dash} />
              {curve.name}
            </button>
          );
        })}
        {showStockLine ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
            <Swatch color={LAB_PALETTE.stock} width={LAB_PALETTE.stockLine} dash="6 4" />
            {stockView.label}
          </span>
        ) : null}
      </div>
      {xLines.some((line) => line.readout) ? (
        <ul aria-label="Peak delta" className="mt-2 flex list-none flex-wrap gap-x-6 gap-y-1.5">
          {xLines
            .filter((line) => line.readout)
            .map((line) => (
              <li
                key={line.key}
                className="inline-flex max-w-full items-center gap-2 whitespace-nowrap text-sm font-semibold tabular-nums"
                style={{ color: line.color ?? "#e4e4e7" }}
              >
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-950" style={{ backgroundColor: line.color ?? "#e4e4e7" }} />
                {line.readout}
              </li>
            ))}
        </ul>
      ) : null}
      {role === "pnl" && breakevens.length > 0 ? (
        <ul aria-label="Breakevens" className="mt-2 flex list-none flex-wrap gap-x-6 gap-y-1.5">
          {breakevens.map((mark) => (
            <li
              key={`${mark.id}-${mark.spot}`}
              className="inline-flex max-w-full items-center gap-2 whitespace-nowrap text-sm font-semibold tabular-nums"
              style={{ color: mark.color }}
            >
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-950" style={{ backgroundColor: mark.color }} />
              {breakevenReadout(displayNames.get(mark.id) ?? "Structure", mark.spot)}
            </li>
          ))}
        </ul>
      ) : null}
      {annotate && chrome.showCrossovers ? (
        <ol className="mt-3 flex list-none flex-wrap gap-x-4 gap-y-2" aria-label="Crossover legend">
          {callouts.length === 0 ? (
            <li className="text-xs text-zinc-300">No crossovers on the curves in view.</li>
          ) : (
            callouts.map((callout) => {
              const color =
                curves.find((curve) => curve.structureId === callout.structureId && curve.horizonId === callout.horizonId)?.color ??
                LAB_PALETTE.axis;
              return (
                <li key={`${callout.horizonId}-${callout.n}`} className="flex max-w-xl items-start gap-2 text-sm text-zinc-100">
                  <span
                    className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-zinc-950"
                    style={{ backgroundColor: color }}
                  >
                    {callout.n}
                  </span>
                  <span>{callout.text}</span>
                </li>
              );
            })
          )}
        </ol>
      ) : null}
      {footer}
      {annotate && footer == null ? (
        <div className="mt-3 border-t border-zinc-700 pt-2">
          <p className="text-xs font-semibold text-zinc-300">At expiry if spot is {readoutSpot.toFixed(2)}</p>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {marked.map((row) => (
              <span key={row.spec.id} className="text-sm font-semibold tabular-nums" style={{ color: seriesColor(row.spec.slot) }}>
                {displayNames.get(row.spec.id) ?? row.spec.label} {money(capitalExpiryPnl(row, readoutSpot), masked)}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function buildChartRows(
  evaluation: LabEvaluation,
  curves: readonly CurveView[],
  showStock: boolean,
  stockView: StockBenchmarkView,
  pnlAdjust?: (curve: CurveView, spot: number, pnl: number) => number,
): ChartRow[] {
  const priced = evaluation.structures.filter(isPlottableStructure);
  const spots = evaluation.axis.length > 0 ? evaluation.axis : (priced[0]?.curves[0]?.points.map((point) => point.spot) ?? []);
  const stockId = showStock ? stockHorizonId(evaluation, curves) : null;
  const stock = stockId ? evaluation.stock.find((series) => series.horizonId === stockId) : undefined;
  return spots.map((spot) => {
    const row: ChartRow = { spot };
    for (const curve of curves) {
      const points = priced
        .find((item) => item.spec.id === curve.structureId)
        ?.curves.find((item) => item.horizonId === curve.horizonId)?.points;
      const sampled = points ? samplePnl(points, spot) : null;
      const pnl = sampled == null ? null : pnlAdjust ? pnlAdjust(curve, spot, sampled) : sampled;
      if (pnl != null) row[curve.key] = pnl;
    }
    if (stock) row.stock = plottedStockPnl(spot, evaluation, stockView);
    return row;
  });
}

function chartFrame(
  rows: readonly ChartRow[],
  curves: readonly CurveView[],
  spotWindow: { min: number; max: number },
  yAxis: ChartChrome["yAxis"],
  profit: readonly ProfitCrossover[],
  yMode: "profit" | "data",
  spot: number,
): { limits: ChartView; home: ChartView } {
  const xs = rows.map((row) => row.spot);
  let xMin = xs.length > 0 ? Math.min(...xs) : spotWindow.min;
  let xMax = xs.length > 0 ? Math.max(...xs) : spotWindow.max;
  if (!(xMax > xMin)) {
    xMin -= 1;
    xMax += 1;
  }
  const samples: ChartPoint[] = [];
  for (const row of rows) {
    for (const curve of curves) {
      const value = row[curve.key];
      if (typeof value === "number") samples.push({ x: row.spot, y: value });
    }
    if (typeof row.stock === "number") samples.push({ x: row.spot, y: row.stock });
  }
  const dataY = padSpan(
    samples.map((sample) => sample.y),
    0.08,
  );
  const structureIds = new Set(curves.map((curve) => curve.structureId));
  const multiDate = new Set(curves.map((curve) => curve.horizonId)).size > 1;
  let wing: { min: number; max: number } | null = null;
  // One curve can frame its profit wing. Several dates need the shared window,
  // or the home view clips every date except the largest swing.
  if (yMode === "profit" && structureIds.size === 1 && !multiDate) {
    let magnitude = -1;
    for (const curve of curves) {
      const samples: ChartPoint[] = [];
      for (const row of rows) {
        const value = row[curve.key];
        if (typeof value === "number") samples.push({ x: row.spot, y: value });
      }
      const span = profitSideSpan(samples, spot);
      if (!span) continue;
      const swing = samples.reduce((max, sample) => Math.max(max, Math.abs(sample.y)), 0);
      if (swing > magnitude) {
        magnitude = swing;
        wing = span;
      }
    }
  }
  const profitX = wing ?? (profit.length > 0 ? paddedPriceSpan(profit.map((crossover) => crossover.spot)) : null);
  const homeX = profitX ?? { min: spotWindow.min, max: Math.max(spotWindow.max, spotWindow.min + 1e-6) };
  const profitY =
    yMode === "profit" && profitX && !multiDate
      ? profitRegionY(
          [...samples, ...profit.map((crossover) => ({ x: crossover.spot, y: crossover.pnl }))],
          profitX.min,
          profitX.max,
        )
      : null;
  const autoY = profitY ?? ySpanForX(samples, homeX.min, homeX.max) ?? dataY;
  const windowY = yAxis.kind === "manual" ? { min: yAxis.min, max: yAxis.max } : autoY;
  let yMin = Math.min(dataY.min, windowY.min);
  let yMax = Math.max(dataY.max, windowY.max);
  if (!(yMax > yMin)) {
    yMin -= 1;
    yMax += 1;
  }
  const limits: ChartView = { xMin, xMax, yMin, yMax };
  const homeY = { min: windowY.min, max: Math.max(windowY.max, windowY.min + 1e-6) };
  // Clamp price into the data. Keep the profit vertical span intact: clamping it
  // against the full loss-to-gain range would reopen the empty loss region.
  return {
    limits,
    home: clampView(
      { xMin: homeX.min, xMax: Math.max(homeX.max, homeX.min + 1e-6), yMin: homeY.min, yMax: homeY.max },
      { xMin, xMax, yMin: homeY.min, yMax: homeY.max },
    ),
  };
}

function padSpan(values: readonly number[], ratio: number): { min: number; max: number } {
  if (values.length === 0) return { min: -1, max: 1 };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max((hi - lo) * ratio, 1);
  return { min: lo - pad, max: hi + pad };
}

function plotGeometry(root: HTMLElement): { grid: DOMRect; plot: DOMRect } | null {
  const plot = root.getBoundingClientRect();
  if (plot.width < 2 || plot.height < 2) return null;
  const grid = root.querySelector(".recharts-cartesian-grid")?.getBoundingClientRect() ?? plot;
  if (grid.width < 2 || grid.height < 2) return null;
  return { grid, plot };
}

function pointToData(clientX: number, clientY: number, grid: DOMRect, view: ChartView): ChartPoint {
  const x = Math.min(Math.max(clientX, grid.left), grid.right);
  const y = Math.min(Math.max(clientY, grid.top), grid.bottom);
  return {
    x: view.xMin + ((x - grid.left) / grid.width) * (view.xMax - view.xMin),
    y: view.yMax - ((y - grid.top) / grid.height) * (view.yMax - view.yMin),
  };
}

function calloutY(
  priced: readonly PricedStructure[],
  curves: readonly CurveView[],
  horizonId: string,
  structureId: string,
  spot: number,
): number | null {
  if (!curves.some((curve) => curve.structureId === structureId && curve.horizonId === horizonId)) return null;
  const points = priced.find((row) => row.spec.id === structureId)?.curves.find((curve) => curve.horizonId === horizonId)?.points;
  return points ? samplePnl(points, spot) : null;
}

function zoneBands(
  evaluation: LabEvaluation,
  curves: readonly CurveView[],
  xLo: number,
  xHi: number,
): { key: string; x1: number; x2: number; color: string }[] {
  const byHorizon = new Map<string, Set<string>>();
  for (const curve of curves) {
    const ids = byHorizon.get(curve.horizonId) ?? new Set<string>();
    ids.add(curve.structureId);
    byHorizon.set(curve.horizonId, ids);
  }
  const bands: { key: string; x1: number; x2: number; color: string }[] = [];
  for (const [horizonId, ids] of byHorizon) {
    const horizon = evaluation.horizons.find((item) => item.id === horizonId);
    if (!horizon?.settlement || ids.size < 2) continue;
    const board = boardForVisible(evaluation, ids);
    if (!board) continue;
    board.zones.forEach((zone, index) => {
      const x1 = Math.max(zone.lo, xLo);
      const x2 = Math.min(zone.hi ?? xHi, xHi);
      if (!(x2 > x1)) return;
      bands.push({ key: `${horizonId}:${zone.bestId}:${index}`, x1, x2, color: zoneColor(evaluation, zone) });
    });
  }
  return bands;
}

function boardForVisible(evaluation: LabEvaluation, ids: ReadonlySet<string>): ExpiryBoard | null {
  return (
    evaluation.expiryBoards.find((board) => {
      const options = board.structureIds.filter((id) => id !== "stock");
      return board.exact && options.length >= 2 && options.every((id) => ids.has(id));
    }) ?? null
  );
}

function zoneColor(evaluation: LabEvaluation, zone: ExpiryZone): string {
  if (zone.bestId === "stock") return LAB_PALETTE.stock;
  const row = evaluation.structures.find((item) => item.spec.id === zone.bestId);
  return seriesColor(row?.spec.slot ?? 0);
}

type LaneView = { x?: number; y?: number; width?: number; height?: number };

function topLaneLabel(text: string, fill: string, lane: number) {
  function TopLaneLabel({ viewBox }: { viewBox?: LaneView }) {
    const x = viewBox?.x ?? 0;
    const y = viewBox?.y ?? 0;
    return (
      <text x={x + 6} y={y + 14 + lane * 16} fill={fill} fontSize={13} fontWeight={600}>
        {text}
      </text>
    );
  }
  return TopLaneLabel;
}

function rightLaneLabel(text: string, fill: string, lane: number) {
  function RightLaneLabel({ viewBox }: { viewBox?: LaneView }) {
    const x = (viewBox?.x ?? 0) + (viewBox?.width ?? 0);
    const y = (viewBox?.y ?? 0) + 14 + lane * 16;
    return (
      <text x={x - 6} y={y} fill={fill} fontSize={13} fontWeight={600} textAnchor="end">
        {text}
      </text>
    );
  }
  return RightLaneLabel;
}

function calloutLaneLabel(text: string, fill: string, lane: number) {
  function CalloutLaneLabel({ viewBox }: { viewBox?: LaneView }) {
    const x = (viewBox?.x ?? 0) + (viewBox?.width ?? 0) / 2;
    const y = viewBox?.y ?? 0;
    const height = viewBox?.height ?? 0;
    if (lane === 0) {
      return (
        <text x={x} y={y + height / 2} fill="#09090b" fontSize={11} fontWeight={700} textAnchor="middle" dominantBaseline="central">
          {text}
        </text>
      );
    }
    return (
      <text x={x} y={y - 4 - (lane - 1) * 16} fill={fill} fontSize={12} fontWeight={700} textAnchor="middle">
        {text}
      </text>
    );
  }
  return CalloutLaneLabel;
}
