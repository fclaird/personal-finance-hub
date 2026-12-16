import { useEffect, useRef, useState } from "react";

import { DEFAULT_DRAW_STYLE, type Drawing, type DrawPoint, type TrendExtend } from "@/lib/charts/drawings";
import { sma } from "@/lib/charts/indicators";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { CANDLE_DOWN, CANDLE_UP, CHART_BG, CHART_BORDER, CHART_GRID, CHART_TEXT } from "@/lib/charts/palette";
import { COST_BASIS_COLOR } from "@/lib/charts/costBasis";
import { strikeMark } from "@/lib/charts/strikeMark";
import type { ChartCandle, ChartTime } from "@/lib/charts/types";
import { visibleCandleSlice, visibleProfileBinCount, volumeProfile } from "@/lib/charts/volumeProfile";
import { paintDrawings, paintProfile, type Projector } from "@/app/components/tvchart/paintOverlay";
import type { PhoneCost, PhoneLine } from "@/lib/phoneCharts/protocol";

type Tool = "crosshair" | "trend";

type Draft = { a: DrawPoint; cursor: DrawPoint | null };

export function ChartPane({
  bars,
  smaOn,
  lines,
  cost,
  drawings,
  extend,
  tool,
  onDrawings,
  onTool,
}: {
  bars: ChartCandle[];
  smaOn: readonly boolean[];
  lines: readonly PhoneLine[];
  cost: PhoneCost | null;
  drawings: Drawing[];
  extend: TrendExtend;
  tool: Tool;
  onDrawings: (next: Drawing[]) => void;
  onTool: (tool: Tool) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bagRef = useRef<Bag | null>(null);
  const barsRef = useRef(bars);
  const linesRef = useRef(lines);
  const costRef = useRef(cost);
  const drawRef = useRef(drawings);
  const toolRef = useRef(tool);
  const extendRef = useRef(extend);
  const draftRef = useRef<Draft | null>(null);
  const onDrawingsRef = useRef(onDrawings);
  const onToolRef = useRef(onTool);
  const paintRef = useRef<() => void>(() => {});
  const fitKey = useRef("");
  const profileRef = useRef<ReturnType<typeof volumeProfile>>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [profile, setProfile] = useState<ReturnType<typeof volumeProfile>>([]);
  const [ready, setReady] = useState(0);
  profileRef.current = profile;
  barsRef.current = bars;
  linesRef.current = lines;
  costRef.current = cost;
  drawRef.current = drawings;
  toolRef.current = tool;
  extendRef.current = extend;
  draftRef.current = draft;
  onDrawingsRef.current = onDrawings;
  onToolRef.current = onTool;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let dead = false;
    let detach = () => {};
    let rangeTimer: ReturnType<typeof setTimeout> | null = null;
    void import("lightweight-charts").then((lwc) => {
      if (dead || !hostRef.current) return;
      const chart = lwc.createChart(hostRef.current, {
        autoSize: true,
        layout: { background: { type: lwc.ColorType.Solid, color: CHART_BG }, textColor: CHART_TEXT, fontSize: 11 },
        grid: { vertLines: { color: CHART_GRID }, horzLines: { color: CHART_GRID } },
        crosshair: { mode: lwc.CrosshairMode.Normal },
        rightPriceScale: { borderColor: CHART_BORDER },
        timeScale: {
          borderColor: CHART_BORDER,
          timeVisible: typeof barsRef.current[0]?.time === "number",
          secondsVisible: false,
          rightOffset: 4,
        },
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
        kineticScroll: { mouse: false, touch: true },
      });
      const series = chart.addSeries(lwc.CandlestickSeries, {
        upColor: CANDLE_UP,
        downColor: CANDLE_DOWN,
        borderUpColor: CANDLE_UP,
        borderDownColor: CANDLE_DOWN,
        wickUpColor: CANDLE_UP,
        wickDownColor: CANDLE_DOWN,
        priceLineVisible: true,
      });
      const ma = DEFAULT_INDICATORS.ma.map((setting) =>
        chart.addSeries(lwc.LineSeries, {
          color: setting.color,
          lineWidth: 3,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        }),
      );
      const bag: Bag = { lwc, chart, series, ma, priceLines: [], guideLines: [], guideKey: "" };
      bagRef.current = bag;
      const report = () => {
        const range = chart.timeScale().getVisibleLogicalRange();
        const height = hostRef.current?.clientHeight ?? 0;
        if (!range) return;
        if (rangeTimer) clearTimeout(rangeTimer);
        rangeTimer = setTimeout(() => {
          const slice = visibleCandleSlice(barsRef.current, range.from, range.to);
          setProfile(volumeProfile(slice, visibleProfileBinCount(height)));
        }, 120);
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(report);
      chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
        paintRef.current();
        syncPhoneCost(bag, costRef.current, hostRef.current?.clientHeight ?? 0);
      });
      setReady((n) => n + 1);
      detach = () => {
        chart.remove();
        bagRef.current = null;
      };
      report();
    });
    return () => {
      dead = true;
      if (rangeTimer) clearTimeout(rangeTimer);
      detach();
    };
  }, []);

  useEffect(() => {
    const bag = bagRef.current;
    if (!bag) return;
    const draw = tool === "trend";
    bag.chart.applyOptions({
      handleScroll: draw ? false : { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: draw ? false : { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      kineticScroll: { mouse: false, touch: !draw },
    });
  }, [tool, ready]);

  useEffect(() => {
    const bag = bagRef.current;
    if (!bag || bars.length === 0) return;
    bag.series.setData(bars.map((bar) => ({ time: bar.time as never, open: bar.open, high: bar.high, low: bar.low, close: bar.close })));
    const closes = bars.map((bar) => bar.close);
    DEFAULT_INDICATORS.ma.forEach((setting, index) => {
      const values = sma(closes, setting.period);
      const data: Array<{ time: ChartTime; value: number }> = [];
      for (let i = 0; i < bars.length; i++) {
        const value = values[i];
        if (value == null) continue;
        data.push({ time: bars[i]!.time, value });
      }
      const line = bag.ma[index];
      if (!line) return;
      const visible = smaOn[index] !== false;
      line.setData(data as never);
      line.applyOptions({ color: setting.color, lineWidth: 3, visible, lastValueVisible: false });
    });
    placePhoneLines(bag, lines);
    syncPhoneCost(bag, cost, hostRef.current?.clientHeight ?? 0);
    const count = bars.length;
    const key = `${count}:${String(bars[0]?.time)}:${String(bars[count - 1]?.time)}`;
    if (fitKey.current !== key) {
      fitKey.current = key;
      bag.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, count - 120), to: count + 4 });
    }
    paintRef.current();
  }, [ready, bars, smaOn, lines, cost]);

  function paint() {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    const bag = bagRef.current;
    if (!canvas || !host || !bag) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const projector = makeProjector(bag, width, height);
    paintProfile(ctx, profileRef.current, CANDLE_UP, CANDLE_DOWN, projector, { up: true, down: true });
    const pending = draftRef.current;
    const preview: Drawing | null =
      pending?.cursor != null
        ? { id: "preview", type: "trend", a: pending.a, b: pending.cursor, extend: extendRef.current, ...DEFAULT_DRAW_STYLE }
        : null;
    paintDrawings(ctx, preview ? drawRef.current.concat(preview) : drawRef.current, null, projector);
  }

  paintRef.current = paint;
  useEffect(() => {
    paintRef.current();
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    function local(event: PointerEvent) {
      const rect = host!.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }
    function pointAt(x: number, y: number): DrawPoint | null {
      const bag = bagRef.current;
      if (!bag) return null;
      const rawTime = bag.chart.timeScale().coordinateToTime(x);
      const price = bag.series.coordinateToPrice(y);
      if (rawTime == null || price == null || !Number.isFinite(price)) return null;
      const key = timeKey(rawTime);
      let best: ChartTime | null = null;
      let bestD = Infinity;
      for (const time of barsRef.current.map((bar) => bar.time)) {
        const d = typeof time === "number" ? Math.abs(time - Number(key)) : Math.abs(Date.parse(String(time)) - Date.parse(key));
        if (d < bestD) {
          bestD = d;
          best = time;
        }
      }
      return { time: best ?? (typeof rawTime === "number" ? rawTime : key), price: Number(price) };
    }
    function onDown(event: PointerEvent) {
      if (toolRef.current !== "trend" || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const pos = local(event);
      const point = pointAt(pos.x, pos.y);
      if (!point) return;
      const pending = draftRef.current;
      if (!pending) {
        const next = { a: point, cursor: point };
        draftRef.current = next;
        setDraft(next);
        return;
      }
      if (pending.a.time === point.time && pending.a.price === point.price) return;
      const drawing: Drawing = {
        id: crypto.randomUUID(),
        type: "trend",
        a: pending.a,
        b: point,
        extend: extendRef.current,
        ...DEFAULT_DRAW_STYLE,
      };
      draftRef.current = null;
      setDraft(null);
      onDrawingsRef.current(drawRef.current.concat(drawing));
      onToolRef.current("crosshair");
    }
    function onMove(event: PointerEvent) {
      if (toolRef.current !== "trend" || !draftRef.current) return;
      const pos = local(event);
      const point = pointAt(pos.x, pos.y);
      if (!point) return;
      const next = { a: draftRef.current.a, cursor: point };
      draftRef.current = next;
      setDraft(next);
    }
    function onTouchMove(event: TouchEvent) {
      if (event.touches.length > 0) event.preventDefault();
    }
    host.addEventListener("pointerdown", onDown, true);
    host.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("pointermove", onMove);
    return () => {
      host.removeEventListener("pointerdown", onDown, true);
      host.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointermove", onMove);
    };
  }, [ready]);

  return (
    <div ref={hostRef} className="stage" data-testid="chart">
      <canvas ref={canvasRef} className="overlay" />
    </div>
  );
}

type Bag = {
  lwc: typeof import("lightweight-charts");
  chart: import("lightweight-charts").IChartApi;
  series: import("lightweight-charts").ISeriesApi<"Candlestick">;
  ma: Array<import("lightweight-charts").ISeriesApi<"Line">>;
  priceLines: import("lightweight-charts").IPriceLine[];
  guideLines: import("lightweight-charts").IPriceLine[];
  guideKey: string;
};

function placePhoneLines(bag: Bag, lines: readonly PhoneLine[]) {
  for (const priceLine of bag.priceLines) bag.series.removePriceLine(priceLine);
  bag.priceLines = [];
  for (const line of lines) {
    const mark = strikeMark(line.right, line.side === "short" ? -1 : 1);
    bag.priceLines.push(
      bag.series.createPriceLine({
        price: line.price,
        color: mark.color,
        lineWidth: 2,
        lineStyle: bag.lwc.LineStyle.Dashed,
        axisLabelVisible: true,
        title: mark.label,
      }),
    );
  }
}

function syncPhoneCost(bag: Bag, cost: PhoneCost | null, plotHeight: number) {
  let show = false;
  if (cost && plotHeight > 0 && Number.isFinite(cost.price)) {
    const y = bag.series.priceToCoordinate(cost.price);
    show = y != null && y >= 0 && y <= plotHeight;
  }
  const key = show && cost ? `${cost.price}` : "";
  if (key === bag.guideKey) return;
  bag.guideKey = key;
  for (const line of bag.guideLines) bag.series.removePriceLine(line);
  bag.guideLines = [];
  if (!show || !cost) return;
  bag.guideLines.push(
    bag.series.createPriceLine({
      price: cost.price,
      color: COST_BASIS_COLOR,
      lineWidth: 2,
      lineStyle: bag.lwc.LineStyle.Dashed,
      axisLabelVisible: true,
      title: `↑ Avg ${cost.price.toFixed(2)}`,
    }),
  );
}

function makeProjector(bag: Bag, width: number, height: number): Projector {
  return {
    width,
    height,
    x: (time) => {
      try {
        return bag.chart.timeScale().timeToCoordinate(time as never);
      } catch {
        return null;
      }
    },
    y: (price) => bag.series.priceToCoordinate(price),
  };
}

function timeKey(time: unknown): string {
  if (typeof time === "string" || typeof time === "number") return String(time);
  if (time && typeof time === "object" && "year" in time && "month" in time && "day" in time) {
    const row = time as { year: number; month: number; day: number };
    return `${row.year}-${String(row.month).padStart(2, "0")}-${String(row.day).padStart(2, "0")}`;
  }
  return "";
}
