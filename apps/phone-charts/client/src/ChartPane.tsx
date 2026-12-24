import { useEffect, useRef, useState } from "react";

import { coordinateFromLogical, drawingBarIndex } from "@/lib/charts/drawingAlign";
import { DEFAULT_DRAW_STYLE, drawingsOnChart, type Drawing, type DrawPoint, type TrendExtend } from "@/lib/charts/drawings";
import { ema, sma } from "@/lib/charts/indicators";
import { DEFAULT_INDICATORS, MAX_MA_LINES, type MaBasis, type MaType } from "@/lib/charts/indicatorSettings";
import { alignMaToChart, dailyMaByDate, weeklyMaByDate } from "@/lib/charts/maBasis";
import { phoneCrosshairFormatter, phoneTickMarkFormatter } from "@/lib/phoneCharts/axisLabel";
import type { PhoneIchimoku, PhoneMaRibbon } from "@/lib/phoneCharts/protocol";
import { resolvePhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import {
  buildPhoneIchimokuView,
  phoneIchimokuCloudOn,
  phoneIchimokuLineOn,
  phoneOverlayAutoscale,
  type PhoneIchimokuView,
} from "./ichimokuView";
import { CANDLE_DOWN, CANDLE_UP, CHART_BG, CHART_BORDER, CHART_GRID, CHART_TEXT } from "@/lib/charts/palette";
import { COST_BASIS_COLOR } from "@/lib/charts/costBasis";
import { extendedHoursLine } from "@/lib/charts/extendedHoursLine";
import { listExtendedPhase } from "@/lib/charts/extendedQuote";
import { strikeMark } from "@/lib/charts/strikeMark";
import type { ChartCandle, ChartInterval, ChartTime } from "@/lib/charts/types";
import {
  initialChartVisibleRange,
  profilePlotPaddingPx,
  visibleCandleSlice,
  visibleProfileBinCount,
  volumeProfile,
} from "@/lib/charts/volumeProfile";
import { paintCloud, paintDrawings, paintProfile, type Projector } from "@/app/components/tvchart/paintOverlay";
import { ChartWatermark } from "@/app/components/tvchart/ChartWatermark";
import type { PhoneCost, PhoneLine, PhoneQuote } from "@/lib/phoneCharts/protocol";
import { autoscaleOnSeriesChange, bindPriceAxisTouch, PRICE_AXIS_MIN_PX, type ScaleMode, type ScaleReading } from "./priceScaleTouch";

type Tool = "crosshair" | "trend";

type AxisTime = number | string | { year: number; month: number; day: number };

function formatPhoneCrosshair(time: AxisTime): string {
  return phoneCrosshairFormatter(time) ?? "";
}

function formatPhoneTick(time: AxisTime, tickMarkType: number): string | null {
  return phoneTickMarkFormatter(time, tickMarkType);
}

type Draft = { a: DrawPoint; cursor: DrawPoint | null };

export function ChartPane({
  symbol,
  bars,
  interval,
  seriesKey,
  dailyBars,
  smaOn,
  lines,
  cost,
  quote,
  drawings,
  desktopDrawings,
  ma,
  ichimoku,
  cloudOn,
  extend,
  tool,
  onDrawings,
  onTool,
}: {
  symbol: string;
  bars: ChartCandle[];
  interval: ChartInterval;
  /** `${symbol}:${interval}`. A change returns the price scale to autoscale. */
  seriesKey: string;
  dailyBars: readonly ChartCandle[];
  smaOn: readonly boolean[];
  lines: readonly PhoneLine[];
  cost: PhoneCost | null;
  quote: PhoneQuote | null;
  drawings: Drawing[];
  desktopDrawings: readonly Drawing[];
  ma: PhoneMaRibbon | null;
  ichimoku: PhoneIchimoku | null;
  cloudOn: boolean;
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
  const quoteRef = useRef(quote);
  const intervalRef = useRef(interval);
  const drawRef = useRef(drawings);
  const desktopRef = useRef(desktopDrawings);
  const toolRef = useRef(tool);
  const extendRef = useRef(extend);
  const draftRef = useRef<Draft | null>(null);
  const onDrawingsRef = useRef(onDrawings);
  const onToolRef = useRef(onTool);
  const paintRef = useRef<() => void>(() => {});
  const fitKey = useRef("");
  const seriesKeyRef = useRef<string | null>(null);
  const axisTouchRef = useRef<{ resetSeries(): void } | null>(null);
  const profileRef = useRef<ReturnType<typeof volumeProfile>>([]);
  const ichimokuRef = useRef<PhoneIchimokuView | null>(null);
  const cloudOnRef = useRef(cloudOn);
  const ichimokuSettingsRef = useRef(resolvePhoneIchimoku(ichimoku));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [profile, setProfile] = useState<ReturnType<typeof volumeProfile>>([]);
  const [ready, setReady] = useState(0);
  profileRef.current = profile;
  barsRef.current = bars;
  linesRef.current = lines;
  costRef.current = cost;
  quoteRef.current = quote;
  intervalRef.current = interval;
  drawRef.current = drawings;
  desktopRef.current = desktopDrawings;
  toolRef.current = tool;
  extendRef.current = extend;
  draftRef.current = draft;
  onDrawingsRef.current = onDrawings;
  onToolRef.current = onTool;
  cloudOnRef.current = cloudOn;
  ichimokuSettingsRef.current = resolvePhoneIchimoku(ichimoku);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let dead = false;
    let detach = () => {};
    let rangeTimer: ReturnType<typeof setTimeout> | null = null;
    void import("lightweight-charts").then((lwc) => {
      if (dead || !hostRef.current) return;
      const intraday = typeof barsRef.current[0]?.time === "number";
      const chart = lwc.createChart(hostRef.current, {
        autoSize: true,
        layout: {
          background: { type: lwc.ColorType.Solid, color: "rgba(0,0,0,0)" },
          textColor: CHART_TEXT,
          fontSize: 11,
          attributionLogo: false,
        },
        grid: { vertLines: { color: CHART_GRID }, horzLines: { color: CHART_GRID } },
        crosshair: { mode: lwc.CrosshairMode.Normal },
        localization: {
          timeFormatter: intraday ? formatPhoneCrosshair : undefined,
        },
        rightPriceScale: { borderColor: CHART_BORDER, minimumWidth: PRICE_AXIS_MIN_PX, autoScale: true },
        timeScale: {
          borderColor: CHART_BORDER,
          timeVisible: intraday,
          secondsVisible: false,
          rightOffset: 4,
          rightOffsetPixels: 0,
          tickMarkFormatter: formatPhoneTick,
        },
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: {
          axisPressedMouseMove: { time: true, price: true },
          axisDoubleClickReset: { time: true, price: true },
          mouseWheel: true,
          pinch: true,
        },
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
      const overlayLine = (color: string) =>
        chart.addSeries(lwc.LineSeries, {
          color,
          lineWidth: 2,
          visible: false,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          autoscaleInfoProvider: phoneOverlayAutoscale,
        });
      const maSeries = Array.from({ length: MAX_MA_LINES }, () => overlayLine("#e4e4e7"));
      const bag: Bag = {
        lwc,
        chart,
        series,
        ma: maSeries,
        conversion: overlayLine("#2962FF"),
        base: overlayLine("#E53935"),
        spanA: overlayLine("#A5D6A7"),
        spanB: overlayLine("#EF9A9A"),
        lagging: overlayLine("#9CCC65"),
        priceLines: [],
        guideLines: [],
        guideKey: "",
        scaleMode: intraday ? "intraday" : "daily",
        padKey: "",
      };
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
        const height = hostRef.current?.clientHeight ?? 0;
        placePhoneLines(bag, linesRef.current, height);
        syncPhoneGuides(bag, costRef.current, quoteRef.current, intervalRef.current, height);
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
      handleScale: draw
        ? false
        : {
            axisPressedMouseMove: { time: true, price: true },
            axisDoubleClickReset: { time: true, price: true },
            mouseWheel: true,
            pinch: true,
          },
      kineticScroll: { mouse: false, touch: !draw },
    });
  }, [tool, ready]);

  useEffect(() => {
    const bag = bagRef.current;
    if (!bag || bars.length === 0) return;
    const intraday = typeof bars[0]?.time === "number";
    const scaleMode = intraday ? "intraday" : "daily";
    if (bag.scaleMode !== scaleMode) {
      bag.scaleMode = scaleMode;
      bag.chart.applyOptions({
        localization: {
          timeFormatter: intraday ? formatPhoneCrosshair : null,
        },
        timeScale: {
          timeVisible: intraday,
          secondsVisible: false,
          tickMarkFormatter: formatPhoneTick,
        },
      });
    }
    if (autoscaleOnSeriesChange(seriesKeyRef.current, seriesKey)) {
      seriesKeyRef.current = seriesKey;
      axisTouchRef.current?.resetSeries();
      bag.chart.priceScale("right").setAutoScale(true);
    }
    const ichi = buildPhoneIchimokuView(bars, interval, ichimoku);
    ichimokuRef.current = ichi;
    bag.series.setData(ichi.candleData as never);
    const closes = bars.map((bar) => bar.close);
    const ribbon = ma && ma.lines.length > 0 ? ma.lines : DEFAULT_INDICATORS.ma;
    const master = ma ? ma.visible : true;
    for (let index = 0; index < bag.ma.length; index++) {
      const line = bag.ma[index];
      const setting = ribbon[index];
      if (!line) continue;
      if (!setting) {
        line.setData([]);
        line.applyOptions({ visible: false });
        continue;
      }
      const values = ribbonValues(setting, closes, bars, dailyBars, interval);
      const data: Array<{ time: ChartTime; value: number }> = [];
      for (let i = 0; i < bars.length; i++) {
        const value = values[i];
        if (value == null) continue;
        data.push({ time: bars[i]!.time, value });
      }
      const width = setting.width === 1 || setting.width === 2 || setting.width === 3 || setting.width === 4 ? setting.width : 2;
      const visible = master && setting.visible && smaOn[index] !== false;
      line.setData(data as never);
      line.applyOptions({
        color: setting.color,
        lineWidth: width < 2 ? 2 : width,
        visible,
        lastValueVisible: false,
        autoscaleInfoProvider: phoneOverlayAutoscale,
      });
    }
    applyIchimokuLines(bag, ichi, cloudOn);
    placePhoneLines(bag, lines, hostRef.current?.clientHeight ?? 0);
    syncPhoneGuides(bag, cost, quote, interval, hostRef.current?.clientHeight ?? 0);
    const count = bars.length;
    const key = `${count}:${String(bars[0]?.time)}:${String(bars[count - 1]?.time)}:${cloudOn ? ichi.settings.displacement : 0}`;
    const host = hostRef.current;
    const chartWidth = host?.clientWidth ?? 0;
    const plotWidth = bag.chart.timeScale().width();
    const spacing = bag.chart.timeScale().options().barSpacing;
    const paddingPx = profilePlotPaddingPx(chartWidth, plotWidth);
    bag.chart.timeScale().applyOptions({ rightOffsetPixels: paddingPx });
    if (fitKey.current !== key) {
      fitKey.current = key;
      const ahead = cloudOn ? Math.max(4, ichi.settings.displacement) : 4;
      bag.chart.timeScale().setVisibleLogicalRange(
        initialChartVisibleRange({
          barCount: count,
          lookback: 120,
          compactExtra: ahead,
          profileVisible: true,
          chartWidth,
          plotWidth,
          barSpacing: typeof spacing === "number" ? spacing : 6,
        }),
      );
    }
    bag.padKey = `${chartWidth}:${plotWidth}:${count}`;
    paintRef.current();
  }, [ready, bars, dailyBars, interval, seriesKey, smaOn, lines, ma, ichimoku, cloudOn, cost, quote]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const bag = bagRef.current;
      if (!bag) return;
      syncPhoneGuides(bag, costRef.current, quoteRef.current, intervalRef.current, hostRef.current?.clientHeight ?? 0);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [ready]);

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
    const projector = makeProjector(bag, width, height, barsRef.current, intervalRef.current);
    paintProfile(ctx, profileRef.current, CANDLE_UP, CANDLE_DOWN, projector, { up: true, down: true });
    const ichi = ichimokuRef.current;
    if (ichi && phoneIchimokuCloudOn(ichimokuSettingsRef.current, cloudOnRef.current)) {
      paintCloud(ctx, ichi.cloud, makeTimeProjector(bag, width, height));
    }
    if (desktopRef.current.length > 0) paintDrawings(ctx, drawingsOnChart(desktopRef.current), null, projector);
    const pending = draftRef.current;
    const preview: Drawing | null =
      pending?.cursor != null
        ? { id: "preview", type: "trend", a: pending.a, b: pending.cursor, extend: extendRef.current, ...DEFAULT_DRAW_STYLE }
        : null;
    const phoneDrawings = drawingsOnChart(drawRef.current);
    paintDrawings(ctx, preview ? phoneDrawings.concat(preview) : phoneDrawings, null, projector);
  }

  paintRef.current = paint;
  useEffect(() => {
    paintRef.current();
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !bagRef.current) return;
    const binding = bindPriceAxisTouch(host, {
      read(): ScaleReading | null {
        const bag = bagRef.current;
        const node = hostRef.current;
        if (!bag || !node) return null;
        const scale = bag.chart.priceScale("right");
        const visible = scale.getVisibleRange();
        if (!visible || !(visible.to > visible.from)) return null;
        let timeAxisHeight = 28;
        try {
          timeAxisHeight = bag.chart.timeScale().height();
        } catch {
          timeAxisHeight = 28;
        }
        const mode: ScaleMode = scale.options().mode === bag.lwc.PriceScaleMode.Logarithmic ? "log" : "linear";
        return {
          plotWidth: node.clientWidth,
          plotHeight: node.clientHeight,
          scaleWidth: scale.width(),
          timeAxisHeight,
          range: { from: visible.from, to: visible.to },
          mode,
        };
      },
      apply(internal) {
        const bag = bagRef.current;
        const node = hostRef.current;
        if (!bag || !node) return;
        bag.chart.priceScale("right").setVisibleRange(internal);
        placePhoneLines(bag, linesRef.current, node.clientHeight);
        syncPhoneGuides(bag, costRef.current, quoteRef.current, intervalRef.current, node.clientHeight);
        paintRef.current();
      },
      reset() {
        const bag = bagRef.current;
        const node = hostRef.current;
        if (!bag || !node) return;
        bag.chart.priceScale("right").setAutoScale(true);
        placePhoneLines(bag, linesRef.current, node.clientHeight);
        syncPhoneGuides(bag, costRef.current, quoteRef.current, intervalRef.current, node.clientHeight);
        paintRef.current();
      },
    });
    axisTouchRef.current = binding;
    return () => {
      binding.destroy();
      if (axisTouchRef.current === binding) axisTouchRef.current = null;
    };
  }, [ready]);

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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => {
      const bag = bagRef.current;
      if (!bag) return;
      const chartWidth = host.clientWidth;
      const plotWidth = bag.chart.timeScale().width();
      const padKey = `${chartWidth}:${plotWidth}:${barsRef.current.length}`;
      if (bag.padKey === padKey) return;
      bag.padKey = padKey;
      bag.chart.timeScale().applyOptions({ rightOffsetPixels: profilePlotPaddingPx(chartWidth, plotWidth) });
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [ready]);

  return (
    <div ref={hostRef} className="stage" data-testid="chart">
      <ChartWatermark symbol={symbol} />
      <canvas ref={canvasRef} className="overlay" />
    </div>
  );
}

type Bag = {
  lwc: typeof import("lightweight-charts");
  chart: import("lightweight-charts").IChartApi;
  series: import("lightweight-charts").ISeriesApi<"Candlestick">;
  ma: Array<import("lightweight-charts").ISeriesApi<"Line">>;
  conversion: import("lightweight-charts").ISeriesApi<"Line">;
  base: import("lightweight-charts").ISeriesApi<"Line">;
  spanA: import("lightweight-charts").ISeriesApi<"Line">;
  spanB: import("lightweight-charts").ISeriesApi<"Line">;
  lagging: import("lightweight-charts").ISeriesApi<"Line">;
  priceLines: import("lightweight-charts").IPriceLine[];
  guideLines: import("lightweight-charts").IPriceLine[];
  guideKey: string;
  scaleMode: "intraday" | "daily";
  padKey: string;
};

function ribbonValues(
  setting: { period: number; type: MaType; basis?: MaBasis },
  closes: number[],
  bars: readonly ChartCandle[],
  dailyBars: readonly ChartCandle[],
  interval: ChartInterval,
): Array<number | null> {
  const basis = setting.basis === "day" || setting.basis === "week" ? setting.basis : "bar";
  if (basis === "bar") return setting.type === "ema" ? ema(closes, setting.period) : sma(closes, setting.period);
  const dated = dailyBars
    .filter((bar): bar is ChartCandle & { time: string } => typeof bar.time === "string")
    .map((bar) => ({ time: bar.time, close: bar.close }));
  if (dated.length === 0) return bars.map(() => null);
  const byDate = basis === "week" ? weeklyMaByDate(dated, setting.period, setting.type) : dailyMaByDate(dated, setting.period, setting.type);
  return alignMaToChart(
    bars.map((bar) => bar.time),
    interval,
    byDate,
  );
}

type GuideSpec = { key: string; price: number; color: string; title: string };

function phoneGuideSpecs(cost: PhoneCost | null, quote: PhoneQuote | null, interval: ChartInterval, now: Date): GuideSpec[] {
  const specs: GuideSpec[] = [];
  if (cost && Number.isFinite(cost.price) && cost.price > 0) {
    specs.push({ key: `cost:${cost.price}`, price: cost.price, color: COST_BASIS_COLOR, title: `↑ Avg ${cost.price.toFixed(2)}` });
  }
  const extended = extendedHoursLine({
    interval,
    phase: listExtendedPhase(now),
    extendedPrice: quote?.extendedPrice ?? null,
    regularClose: quote?.close ?? null,
  });
  if (extended) specs.push({ key: `ext:${extended.price}:${extended.title}`, price: extended.price, color: extended.color, title: extended.title });
  return specs;
}

function placePhoneLines(bag: Bag, lines: readonly PhoneLine[], plotHeight: number) {
  for (const priceLine of bag.priceLines) bag.series.removePriceLine(priceLine);
  bag.priceLines = [];
  for (const line of lines) {
    if (plotHeight > 0) {
      const y = bag.series.priceToCoordinate(line.price);
      if (y == null || y < 0 || y > plotHeight) continue;
    }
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

/** Cost and extended prints. Extended uses PhoneQuote.extendedPrice against the regular close. Off-pane prices are omitted. */
function syncPhoneGuides(bag: Bag, cost: PhoneCost | null, quote: PhoneQuote | null, interval: ChartInterval, plotHeight: number) {
  const visible: GuideSpec[] = [];
  if (plotHeight > 0) {
    for (const spec of phoneGuideSpecs(cost, quote, interval, new Date())) {
      const y = bag.series.priceToCoordinate(spec.price);
      if (y == null || y < 0 || y > plotHeight) continue;
      visible.push(spec);
    }
  }
  const key = visible.map((spec) => spec.key).join(";");
  if (key === bag.guideKey) return;
  bag.guideKey = key;
  for (const line of bag.guideLines) bag.series.removePriceLine(line);
  bag.guideLines = visible.map((spec) =>
    bag.series.createPriceLine({
      price: spec.price,
      color: spec.color,
      lineWidth: 2,
      lineStyle: bag.lwc.LineStyle.Dashed,
      axisLabelVisible: true,
      title: spec.title,
    }),
  );
}

function lineWidth(value: number): 1 | 2 | 3 | 4 {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : 2;
}

function applyIchimokuLines(bag: Bag, view: PhoneIchimokuView, masterOn: boolean) {
  const settings = view.settings;
  const rows: Array<{
    series: import("lightweight-charts").ISeriesApi<"Line">;
    data: PhoneIchimokuView["conversion"];
    color: string;
    width: number;
    part: boolean;
  }> = [
    { series: bag.conversion, data: view.conversion, color: settings.conversionColor, width: settings.conversionWidth, part: settings.conversionVisible },
    { series: bag.base, data: view.base, color: settings.baseColor, width: settings.baseWidth, part: settings.baseVisible },
    { series: bag.spanA, data: view.spanA, color: settings.spanAColor, width: settings.spanAWidth, part: settings.spanAVisible },
    { series: bag.spanB, data: view.spanB, color: settings.spanBColor, width: settings.spanBWidth, part: settings.spanBVisible },
    { series: bag.lagging, data: view.lagging, color: settings.laggingColor, width: settings.laggingWidth, part: settings.laggingVisible },
  ];
  for (const row of rows) {
    const visible = phoneIchimokuLineOn(masterOn, row.part);
    const width = lineWidth(row.width);
    row.series.setData((visible ? row.data : []) as never);
    row.series.applyOptions({
      color: row.color,
      lineWidth: width < 2 ? 2 : width,
      visible,
      lastValueVisible: false,
      autoscaleInfoProvider: phoneOverlayAutoscale,
    });
  }
}

function makeTimeProjector(bag: Bag, width: number, height: number): Projector {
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

function makeProjector(
  bag: Bag,
  width: number,
  height: number,
  bars: readonly ChartCandle[],
  interval: ChartInterval,
): Projector {
  return {
    width,
    height,
    x: (time) => {
      const first = bars[0]?.time;
      if (first != null && typeof time === typeof first) {
        try {
          const direct = bag.chart.timeScale().timeToCoordinate(time as never);
          if (direct != null && Number.isFinite(direct)) return direct;
        } catch {
          // Cross-timeframe anchors and times outside the series fall through.
        }
      }
      const index = drawingBarIndex(time, bars, interval);
      if (index == null) return null;
      return coordinateFromLogical(index, (logical) => {
        try {
          return bag.chart.timeScale().logicalToCoordinate(logical as never);
        } catch {
          return null;
        }
      });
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
