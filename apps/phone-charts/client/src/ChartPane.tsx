import { useEffect, useMemo, useRef, useState } from "react";

import { coordinateFromLogical, drawingBarIndex } from "@/lib/charts/drawingAlign";
import { drawingsOnChart, type Drawing } from "@/lib/charts/drawings";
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
import { phoneBasicCloudOn, phoneHomilySuiteOn, phoneVolHoleOn, type PhoneCloudMode } from "./cloudMode";
import { buildPhoneHomilyView } from "./homilyView";
import { CANDLE_DOWN, CANDLE_UP, CHART_BG, CHART_BORDER, CHART_GRID, CHART_TEXT } from "@/lib/charts/palette";
import { COST_BASIS_COLOR } from "@/lib/charts/costBasis";
import { extendedHoursLine } from "@/lib/charts/extendedHoursLine";
import { listExtendedPhase } from "@/lib/charts/extendedQuote";
import { phoneExtendedGuide } from "./phoneExtendedGuide";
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
import { paintBbeRibbon, paintChipDistribution, paintHvnRays, paintSqueezeZones } from "@/app/components/tvchart/paintHomily";
import { paintPatterns } from "@/app/components/tvchart/paintPatterns";
import {
  HOMILY_GCAND_BEAR,
  HOMILY_GCAND_BULL,
  HOMILY_GCAND_TURN_DOWN,
  HOMILY_GCAND_TURN_UP,
} from "@/lib/charts/homily/palette";
import type { GcandColor } from "@/lib/charts/homily/bbe";
import type { HomilySuite } from "@/lib/charts/homily/suite";
import { detectChartPatternCandidates, patternReadout } from "@/lib/charts/patterns";
import {
  patternIsMuted,
  readPatternMuteState,
  togglePatternDetectionMute,
  writePatternMuteState,
} from "@/lib/charts/patternMute";
import { readPatternCalloutPrefs, writePatternCalloutPrefs } from "@/lib/charts/patternCalloutPrefs";
import {
  activeChartPattern,
  clampPatternIndex,
  indexAfterPatternMute,
  patternStepperLabel,
  steppableChartPatterns,
  stepPatternIndex,
} from "@/lib/charts/patternView";
import { ChartWatermark } from "@/app/components/tvchart/ChartWatermark";
import type { PhoneCost, PhoneLine, PhoneQuote } from "@/lib/phoneCharts/protocol";
import { PatternInfoSheet } from "./PatternInfoSheet";
import { PATTERN_HOLD_MS, PATTERN_HOLD_MOVE_PX, bindPatternHold, patternHoldIgnoresPoint, patternHoldMoved } from "./patternHold";
import { autoscaleOnSeriesChange, bindPriceAxisTouch, isPriceAxisPoint, PRICE_AXIS_MIN_PX, type ScaleMode, type ScaleReading } from "./priceScaleTouch";

type AxisTime = number | string | { year: number; month: number; day: number };

function formatPhoneCrosshair(time: AxisTime): string {
  return phoneCrosshairFormatter(time) ?? "";
}

function formatPhoneTick(time: AxisTime, tickMarkType: number): string | null {
  return phoneTickMarkFormatter(time, tickMarkType);
}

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
  desktopDrawings,
  ma,
  ichimoku,
  cloudMode,
  volOn,
  strikesOn,
  patternsOn,
  muteTick = 0,
  onMuteChange,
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
  desktopDrawings: readonly Drawing[];
  ma: PhoneMaRibbon | null;
  ichimoku: PhoneIchimoku | null;
  cloudMode: PhoneCloudMode;
  volOn: boolean;
  strikesOn: boolean;
  patternsOn: boolean;
  muteTick?: number;
  onMuteChange?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bagRef = useRef<Bag | null>(null);
  const barsRef = useRef(bars);
  const linesRef = useRef(lines);
  const costRef = useRef(cost);
  const quoteRef = useRef(quote);
  const intervalRef = useRef(interval);
  const desktopRef = useRef(desktopDrawings);
  const volOnRef = useRef(volOn);
  const strikesOnRef = useRef(strikesOn);
  const paintRef = useRef<() => void>(() => {});
  const fitKey = useRef("");
  const seriesKeyRef = useRef<string | null>(null);
  const axisTouchRef = useRef<{ resetSeries(): void } | null>(null);
  const profileRef = useRef<ReturnType<typeof volumeProfile>>([]);
  const ichimokuRef = useRef<PhoneIchimokuView | null>(null);
  const homilyRef = useRef<HomilySuite | null>(null);
  const cloudModeRef = useRef(cloudMode);
  const patternsOnRef = useRef(patternsOn);
  const ichimokuSettingsRef = useRef(resolvePhoneIchimoku(ichimoku));
  const muteState = useMemo(() => {
    return typeof window === "undefined" ? { kinds: [], ids: [], showMuted: false } : readPatternMuteState(window.localStorage);
  }, [muteTick]);
  const detectedPatterns = useMemo(() => {
    if (!patternsOn || (interval !== "1d" && interval !== "1wk")) return [];
    return detectChartPatternCandidates(bars, interval, interval === "1wk" ? { dailyCandles: dailyBars } : undefined);
  }, [bars, dailyBars, interval, patternsOn]);
  const patterns = useMemo(() => steppableChartPatterns(detectedPatterns, muteState), [detectedPatterns, muteState]);
  const [patternIndex, setPatternIndex] = useState(0);
  const [bubblesHidden, setBubblesHidden] = useState(() =>
    typeof window === "undefined" ? false : readPatternCalloutPrefs(window.localStorage).hidden,
  );
  const activePatternIndex = clampPatternIndex(patternIndex, patterns.length);
  const activePatternRow = activeChartPattern(patterns, activePatternIndex);
  const paintedPatterns = useMemo(() => (activePatternRow ? [activePatternRow] : []), [activePatternRow]);
  const patternsRef = useRef(paintedPatterns);
  const showCalloutsRef = useRef(!bubblesHidden);
  const [profile, setProfile] = useState<ReturnType<typeof volumeProfile>>([]);
  const [ready, setReady] = useState(0);
  const [patternInfoOpen, setPatternInfoOpen] = useState(false);
  const patternInfoOpenRef = useRef(false);
  const headingHold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headingStart = useRef<{ x: number; y: number } | null>(null);
  const headingOpened = useRef(false);
  profileRef.current = profile;
  barsRef.current = bars;
  linesRef.current = lines;
  costRef.current = cost;
  quoteRef.current = quote;
  intervalRef.current = interval;
  desktopRef.current = desktopDrawings;
  volOnRef.current = volOn;
  strikesOnRef.current = strikesOn;
  cloudModeRef.current = cloudMode;
  patternsOnRef.current = patternsOn;
  patternsRef.current = paintedPatterns;
  showCalloutsRef.current = !bubblesHidden;
  patternInfoOpenRef.current = patternInfoOpen;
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
          rightOffset: patternsOnRef.current ? 12 : 4,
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
        priceLineColor: CANDLE_UP,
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
          setProfile(volOnRef.current ? volumeProfile(slice, visibleProfileBinCount(height)) : []);
        }, 120);
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(report);
      chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
        paintRef.current();
        const height = hostRef.current?.clientHeight ?? 0;
        placePhoneLines(bag, strikesOnRef.current ? linesRef.current : [], height);
        syncPhoneGuides(bag, strikesOnRef.current ? costRef.current : null, quoteRef.current, intervalRef.current, height);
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
    const homily = buildPhoneHomilyView(bars, cloudMode);
    homilyRef.current = homily;
    const basicCloud = phoneBasicCloudOn(cloudMode);
    bag.series.setData(
      (phoneHomilySuiteOn(cloudMode) ? gcandCandleData(ichi.candleData, homily?.gcand ?? null) : ichi.candleData) as never,
    );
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
    applyIchimokuLines(bag, ichi, basicCloud);
    placePhoneLines(bag, strikesOn ? lines : [], hostRef.current?.clientHeight ?? 0);
    syncPhoneGuides(bag, strikesOn ? cost : null, quote, interval, hostRef.current?.clientHeight ?? 0);
    const count = bars.length;
    const key = `${count}:${String(bars[0]?.time)}:${String(bars[count - 1]?.time)}:${basicCloud ? ichi.settings.displacement : 0}:${volOn ? 1 : 0}:${cloudMode}:${patternsOn ? 1 : 0}`;
    const host = hostRef.current;
    const chartWidth = host?.clientWidth ?? 0;
    const plotWidth = bag.chart.timeScale().width();
    const spacing = bag.chart.timeScale().options().barSpacing;
    const paddingPx = volOn ? profilePlotPaddingPx(chartWidth, plotWidth) : 0;
    bag.chart.timeScale().applyOptions({
      rightOffset: patternsOn ? 12 : 4,
      rightOffsetPixels: paddingPx,
    });
    if (fitKey.current !== key) {
      fitKey.current = key;
      const ahead = basicCloud ? Math.max(4, ichi.settings.displacement) : 4;
      bag.chart.timeScale().setVisibleLogicalRange(
        initialChartVisibleRange({
          barCount: count,
          lookback: 120,
          compactExtra: ahead,
          profileVisible: volOn,
          chartWidth,
          plotWidth,
          barSpacing: typeof spacing === "number" ? spacing : 6,
        }),
      );
    }
    bag.padKey = `${chartWidth}:${plotWidth}:${count}:${volOn ? 1 : 0}`;
    if (!volOn) {
      setProfile([]);
    } else {
      const range = bag.chart.timeScale().getVisibleLogicalRange();
      if (range) setProfile(volumeProfile(visibleCandleSlice(bars, range.from, range.to), visibleProfileBinCount(host?.clientHeight ?? 0)));
    }
    paintRef.current();
  }, [ready, bars, dailyBars, interval, seriesKey, smaOn, lines, ma, ichimoku, cloudMode, cost, quote, volOn, strikesOn, patternsOn]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const bag = bagRef.current;
      if (!bag) return;
      syncPhoneGuides(bag, strikesOnRef.current ? costRef.current : null, quoteRef.current, intervalRef.current, hostRef.current?.clientHeight ?? 0);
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
    if (volOnRef.current) paintProfile(ctx, profileRef.current, CANDLE_UP, CANDLE_DOWN, projector, { up: true, down: true });
    const ichi = ichimokuRef.current;
    const mode = cloudModeRef.current;
    const timeProjector = makeTimeProjector(bag, width, height);
    if (ichi && phoneBasicCloudOn(mode) && phoneIchimokuCloudOn(ichimokuSettingsRef.current, true)) {
      paintCloud(ctx, ichi.cloud, timeProjector);
    }
    const homily = homilyRef.current;
    if (homily && phoneVolHoleOn(mode)) {
      if (homily.ribbon) paintBbeRibbon(ctx, homily.ribbon, barsRef.current.map((bar) => bar.time), timeProjector);
      if (homily.squeeze.length > 0) paintSqueezeZones(ctx, homily.squeeze, timeProjector);
    }
    if (homily && phoneHomilySuiteOn(mode)) {
      if (homily.hvn.length > 0) paintHvnRays(ctx, homily.hvn, timeProjector);
      if (homily.cyq) paintChipDistribution(ctx, homily.cyq, timeProjector);
    }
    if (desktopRef.current.length > 0) paintDrawings(ctx, drawingsOnChart(desktopRef.current), null, projector);
    if (patternsOnRef.current && patternsRef.current.length > 0) {
      const lastBar = barsRef.current[barsRef.current.length - 1];
      paintPatterns(ctx, patternsRef.current, projector, {
        lastTime: lastBar?.time,
        lastClose: lastBar?.close,
        interval: intervalRef.current,
        badges: false,
        variant: "phone",
        showCallouts: showCalloutsRef.current,
      });
    }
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
        placePhoneLines(bag, strikesOnRef.current ? linesRef.current : [], node.clientHeight);
        syncPhoneGuides(bag, strikesOnRef.current ? costRef.current : null, quoteRef.current, intervalRef.current, node.clientHeight);
        paintRef.current();
      },
      reset() {
        const bag = bagRef.current;
        const node = hostRef.current;
        if (!bag || !node) return;
        bag.chart.priceScale("right").setAutoScale(true);
        placePhoneLines(bag, strikesOnRef.current ? linesRef.current : [], node.clientHeight);
        syncPhoneGuides(bag, strikesOnRef.current ? costRef.current : null, quoteRef.current, intervalRef.current, node.clientHeight);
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
    const observer = new ResizeObserver(() => {
      const bag = bagRef.current;
      if (!bag) return;
      const chartWidth = host.clientWidth;
      const plotWidth = bag.chart.timeScale().width();
      const padKey = `${chartWidth}:${plotWidth}:${barsRef.current.length}:${volOnRef.current ? 1 : 0}:${patternsOnRef.current ? 1 : 0}`;
      if (bag.padKey === padKey) return;
      bag.padKey = padKey;
      bag.chart.timeScale().applyOptions({
        rightOffset: patternsOnRef.current ? 12 : 4,
        rightOffsetPixels: volOnRef.current ? profilePlotPaddingPx(chartWidth, plotWidth) : 0,
      });
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [ready]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const binding = bindPatternHold(host, {
      enabled: () => patternsOnRef.current && patternsRef.current.length > 0 && !patternInfoOpenRef.current,
      ignorePoint: (x, y) => {
        const bag = bagRef.current;
        const node = hostRef.current;
        if (!bag || !node) return true;
        let scaleWidth = PRICE_AXIS_MIN_PX;
        let timeAxisHeight = 28;
        try {
          scaleWidth = bag.chart.priceScale("right").width();
          timeAxisHeight = bag.chart.timeScale().height();
        } catch {
          scaleWidth = PRICE_AXIS_MIN_PX;
          timeAxisHeight = 28;
        }
        return patternHoldIgnoresPoint(
          x,
          y,
          {
            plotWidth: node.clientWidth,
            plotHeight: node.clientHeight,
            scaleWidth,
            timeAxisHeight,
          },
          isPriceAxisPoint,
        );
      },
      onHold: () => {
        if (!patternsOnRef.current || patternsRef.current.length === 0) return;
        setPatternInfoOpen(true);
      },
    });
    return () => binding.destroy();
  }, [ready]);

  function clearHeadingHold() {
    if (headingHold.current) clearTimeout(headingHold.current);
    headingHold.current = null;
    headingStart.current = null;
  }

  function openPatternInfo() {
    if (!patternsOn || !activePatternRow) return;
    headingOpened.current = true;
    setPatternInfoOpen(true);
  }

  function toggleActiveMute() {
    if (!activePatternRow || typeof window === "undefined") return;
    const nextMute = togglePatternDetectionMute(muteState, activePatternRow);
    writePatternMuteState(window.localStorage, nextMute);
    const nextList = steppableChartPatterns(detectedPatterns, nextMute);
    setPatternIndex(indexAfterPatternMute(patterns, nextList, activePatternIndex, nextMute));
    onMuteChange?.();
  }

  function toggleBubbles() {
    if (typeof window === "undefined") return;
    const next = !bubblesHidden;
    setBubblesHidden(next);
    writePatternCalloutPrefs(window.localStorage, { hidden: next });
  }

  const activePattern = patternsOn ? activePatternRow ?? undefined : undefined;

  return (
    <div ref={hostRef} className="stage" data-testid="chart" data-cloud-mode={cloudMode}>
      <ChartWatermark symbol={symbol} />
      <canvas ref={canvasRef} className="overlay" />
      {activePattern ? (
        <div className="pattern-readout" data-testid="pattern-readout">
          <div className="pattern-stepper" data-pattern-stepper>
            <button
              type="button"
              className="pattern-chip"
              aria-label="Previous pattern"
              data-pattern-step="prev"
              onClick={(event) => {
                event.stopPropagation();
                setPatternIndex(stepPatternIndex(activePatternIndex, patterns.length, -1));
              }}
            >
              ◀
            </button>
            <span className="pattern-step-label" data-pattern-step-label>
              {patternStepperLabel(activePatternIndex, patterns.length)}
            </span>
            <button
              type="button"
              className="pattern-chip"
              aria-label="Next pattern"
              data-pattern-step="next"
              onClick={(event) => {
                event.stopPropagation();
                setPatternIndex(stepPatternIndex(activePatternIndex, patterns.length, 1));
              }}
            >
              ▶
            </button>
          </div>
          <button
            type="button"
            className="pattern-readout-main"
            aria-haspopup="dialog"
            aria-expanded={patternInfoOpen}
            aria-label={`${patternReadout(activePattern)}. Hold for pattern details`}
            onPointerDown={(event) => {
              if (event.pointerType === "mouse" && event.button !== 0) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              headingOpened.current = false;
              headingStart.current = { x: event.clientX, y: event.clientY };
              if (headingHold.current) clearTimeout(headingHold.current);
              headingHold.current = setTimeout(() => {
                headingHold.current = null;
                openPatternInfo();
              }, PATTERN_HOLD_MS);
            }}
            onPointerMove={(event) => {
              const start = headingStart.current;
              if (!start) return;
              if (patternHoldMoved(event.clientX - start.x, event.clientY - start.y, PATTERN_HOLD_MOVE_PX)) clearHeadingHold();
            }}
            onPointerUp={clearHeadingHold}
            onPointerCancel={clearHeadingHold}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (headingOpened.current) {
                headingOpened.current = false;
                return;
              }
              openPatternInfo();
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="pattern-readout-text">{patternReadout(activePattern)}</span>
            <span className="pattern-readout-hint">Hold</span>
          </button>
          <button
            type="button"
            className="pattern-chip"
            data-pattern-mute
            onClick={(event) => {
              event.stopPropagation();
              toggleActiveMute();
            }}
          >
            {patternIsMuted(activePattern, muteState) ? "Unmute" : "Mute"}
          </button>
          <button
            type="button"
            className="pattern-chip"
            data-pattern-bubbles
            aria-pressed={!bubblesHidden}
            onClick={(event) => {
              event.stopPropagation();
              toggleBubbles();
            }}
          >
            {bubblesHidden ? "Bubbles" : "Hide bubbles"}
          </button>
        </div>
      ) : null}
      {patternInfoOpen && activePattern ? (
        <PatternInfoSheet
          pattern={activePattern}
          muted={patternIsMuted(activePattern, muteState)}
          onToggleMute={toggleActiveMute}
          onClose={() => setPatternInfoOpen(false)}
        />
      ) : null}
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

type GuideSpec = {
  key: string;
  price: number;
  color: string;
  title: string;
  axisLabelColor?: string;
  axisLabelTextColor?: string;
};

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
  if (extended) {
    const guide = phoneExtendedGuide(extended);
    specs.push({
      key: `ext:${guide.price}:${guide.title}`,
      price: guide.price,
      color: guide.color,
      title: guide.title,
      axisLabelColor: guide.axisLabelColor,
      axisLabelTextColor: guide.axisLabelTextColor,
    });
  }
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
  const key = visible.map((spec) => `${spec.key}:${spec.axisLabelColor ?? ""}:${spec.axisLabelTextColor ?? ""}`).join(";");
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
      ...(spec.axisLabelColor ? { axisLabelColor: spec.axisLabelColor } : {}),
      ...(spec.axisLabelTextColor ? { axisLabelTextColor: spec.axisLabelTextColor } : {}),
    }),
  );
}

function lineWidth(value: number): 1 | 2 | 3 | 4 {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : 2;
}

function gcandColor(kind: GcandColor): string {
  if (kind === "turnUp") return HOMILY_GCAND_TURN_UP;
  if (kind === "turnDown") return HOMILY_GCAND_TURN_DOWN;
  if (kind === "bull") return HOMILY_GCAND_BULL;
  return HOMILY_GCAND_BEAR;
}

/** Recolor candles in place. OHLC values stay the same, so the price scale does not move. */
function gcandCandleData(
  rows: PhoneIchimokuView["candleData"],
  colors: ReadonlyArray<GcandColor | null> | null,
): PhoneIchimokuView["candleData"] | Array<PhoneIchimokuView["candleData"][number] & { color?: string; borderColor?: string; wickColor?: string }> {
  if (!colors) return rows;
  let bar = 0;
  return rows.map((row) => {
    if (row.open == null) return row;
    const kind = colors[bar];
    bar += 1;
    if (!kind) return row;
    const color = gcandColor(kind);
    return { ...row, color, borderColor: color, wickColor: color };
  });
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
