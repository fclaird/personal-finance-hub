"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { drawingsOnChart, snapToOhlc, type Drawing, type DrawPoint, type DrawStyle, type TrendExtend } from "@/lib/charts/drawings";
import type { IndicatorVisibility, LineWidthSetting } from "@/lib/charts/indicatorSettings";
import type { ChartModel } from "@/lib/charts/model";
import type { ExpiryGuide } from "@/lib/charts/model";
import { CANDLE_DOWN, CANDLE_UP, CHART_BG, CHART_BORDER, CHART_GRID, CHART_TEXT } from "@/lib/charts/palette";
import type { ChartTool } from "@/lib/charts/tools";
import { strikeMark, type BookOverlay } from "@/lib/charts/bookOverlay";
import {
  initialChartVisibleRange,
  lastVisibleOverlayIndex,
  profilePlotPaddingPx,
  type ProfileBin,
} from "@/lib/charts/volumeProfile";
import { ChartWatermark } from "@/app/components/tvchart/ChartWatermark";
import { coordinateFromLogical, drawingLogicalIndex, shiftDrawingAnchor } from "@/lib/charts/drawingAlign";
import { drawTimeFromLogical } from "@/lib/charts/futureDraw";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";
import { hitTestDrawings, paintBands, paintCloud, paintDrawings, paintExpiryLines, paintProfile, paintSessionShades, type Projector } from "@/app/components/tvchart/paintOverlay";
import { paintBbeRibbon, paintChipDistribution, paintHvnRays, paintSqueezeZones } from "@/app/components/tvchart/paintHomily";
import { paintEarningsMarkers, paintPivotBuyZone, paintRelativeStrength, paintSwingLabels } from "@/app/components/tvchart/paintMarketSurge";
import { hitTestPatternLayouts, layoutPatternHits, paintPatterns, type PatternHitLayout } from "@/app/components/tvchart/paintPatterns";
import { PatternChartReadout } from "@/app/components/tvchart/PatternChartReadout";
import { PatternHoverCard } from "@/app/components/tvchart/PatternHoverCard";
import {
  PATTERN_READOUT_HEIGHT,
  applyOverlayOffset,
  overlayDragOffset,
  patternReadoutSize,
  placePatternReadout,
  type OverlayOffset,
} from "@/lib/charts/patternOverlayLayout";
import {
  PATTERN_HOVER_HIDE_MS,
  isPatternOverlayTarget,
  patternHoverHeld,
  patternPointerClearsHover,
  shouldKeepPatternHoverOnLeave,
  type PatternHoverHold,
} from "@/lib/charts/patternHoverSession";
import { PatternSignalCard } from "@/app/components/tvchart/PatternSignalCard";
import {
  dismissPatternAlert,
  dismissedPatternAlertsSnapshot,
  patternAlertDismissId,
  subscribeDismissedPatternAlerts,
} from "@/lib/charts/patternHelp";
import { patternReadout, type ChartPattern } from "@/lib/charts/patterns";
import type { BuyZone, RsPoint, SwingPivot } from "@/lib/charts/marketSurge/calc";
import type { LinePoint } from "@/lib/charts/model";
import type { BbeRibbonPoint, GcandColor } from "@/lib/charts/homily/bbe";
import type { CyqSnapshot } from "@/lib/charts/homily/cyq";
import type { HvnRay } from "@/lib/charts/homily/hvn";
import type { SqueezeZone } from "@/lib/charts/homily/squeeze";
import {
  HOMILY_GCAND_BEAR,
  HOMILY_GCAND_BULL,
  HOMILY_GCAND_TURN_DOWN,
  HOMILY_GCAND_TURN_UP,
} from "@/lib/charts/homily/palette";
import type { SessionShade } from "@/lib/charts/extendedHours";
import { MAX_MA_LINES } from "@/lib/charts/indicatorSettings";
import { scheduleGuideSync, syncGuidesAfterVisibleRange } from "@/lib/charts/guideSync";

type StageProps = {
  ticker: string;
  model: ChartModel;
  interval: ChartInterval;
  tool: ChartTool;
  magnet: boolean;
  locked: boolean;
  drawingsHidden: boolean;
  drawings: Drawing[];
  pen: DrawStyle;
  trendExtend: TrendExtend;
  onFinished: () => void;
  onVisibleRange: (range: { from: number; to: number; height: number }) => void;
  logScale: boolean;
  onToggleLog: () => void;
  book: BookOverlay | null;
  bookVisible: boolean;
  /** Dashed verticals at each option expiry. Not series markers. */
  expiryGuides: readonly ExpiryGuide[];
  /** Cost basis and extended-hours prints. Drawn only when they sit inside the candle scale. */
  guides: GuideLine[];
  profile: ProfileBin[] | null;
  profileVisible: boolean;
  profileUp: string;
  profileDown: string;
  profileOpacity: number;
  settingsVisible: IndicatorVisibility;
  colors: {
    ma: string[];
    maWidth: LineWidthSetting[];
    conversion: string;
    conversionWidth: LineWidthSetting;
    base: string;
    baseWidth: LineWidthSetting;
    spanA: string;
    spanAWidth: LineWidthSetting;
    spanB: string;
    spanBWidth: LineWidthSetting;
    lagging: string;
    laggingWidth: LineWidthSetting;
    bbMid: string;
    bbMidWidth: LineWidthSetting;
    bbUp: string;
    bbUpWidth: LineWidthSetting;
    bbLo: string;
    bbLoWidth: LineWidthSetting;
    bmsbSma: string;
    bmsbSmaWidth: LineWidthSetting;
    bmsbEma: string;
    bmsbEmaWidth: LineWidthSetting;
    vwap: string;
    vwapWidth: LineWidthSetting;
  };
  onHover: (index: number | null) => void;
  onDrawingsChange: (next: Drawing[]) => void;
  onSelect: (id: string | null) => void;
  /** Workspace selection, including a just-pasted duplicate. */
  selectedId?: string | null;
  sessionShades: SessionShade[];
  homilyRibbon: readonly BbeRibbonPoint[] | null;
  homilyGcand: ReadonlyArray<GcandColor | null> | null;
  homilyHvn: readonly HvnRay[];
  homilyCyq: CyqSnapshot | null;
  homilySqueeze: readonly SqueezeZone[];
  patterns: readonly ChartPattern[];
  patternsVisible: boolean;
  patternIndex?: number;
  patternCount?: number;
  patternMuted?: boolean;
  showCallouts?: boolean;
  onPatternStep?: (delta: number) => void;
  onTogglePatternMute?: () => void;
  onToggleCallouts?: () => void;
  marketSurge?: {
    rs: readonly RsPoint[];
    swings: readonly SwingPivot[];
    zone: BuyZone | null;
    showPivot: boolean;
    earnings: readonly ChartTime[];
    volumeAvg: readonly LinePoint[];
    volumeBars: ChartModel["volume"] | null;
    showVolume: boolean;
  } | null;
};

type Draft =
  | { kind: "trend" | "ray" | "fib" | "measure"; a: DrawPoint; cursor: DrawPoint | null }
  | { kind: "channel"; a: DrawPoint; b: DrawPoint | null; cursor: DrawPoint | null };

export function ChartStage(props: StageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bagRef = useRef<ChartBag | null>(null);
  const propsRef = useRef(props);
  const paintRef = useRef<() => void>(() => {});
  const draftRef = useRef<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(props.selectedId ?? null);
  const [textAt, setTextAt] = useState<{ point: DrawPoint; x: number; y: number } | null>(null);
  const [textValue, setTextValue] = useState("");
  const [ready, setReady] = useState(0);
  const [patternLayouts, setPatternLayouts] = useState<PatternHitLayout[]>([]);
  const [patternHover, setPatternHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [patternReadoutOffset, setPatternReadoutOffset] = useState<OverlayOffset>({ dx: 0, dy: 0 });
  const [patternCardOffset, setPatternCardOffset] = useState<OverlayOffset>({ dx: 0, dy: 0 });
  const patternCardHoverRef = useRef(false);
  const patternCardDragRef = useRef(false);
  const patternReadoutDragRef = useRef<{ startX: number; startY: number; orig: OverlayOffset } | null>(null);
  const patternHoverHideTimerRef = useRef<number | null>(null);
  const dismissedKey = useSyncExternalStore(
    subscribeDismissedPatternAlerts,
    dismissedPatternAlertsSnapshot,
    () => "",
  );
  const dismissedAlerts = dismissedKey ? dismissedKey.split("\n") : [];
  const patternBadgeHoverRef = useRef(false);
  const cancelGuideSyncRef = useRef<(() => void) | null>(null);
  propsRef.current = props;
  draftRef.current = draft;

  const patternHold = useCallback((): PatternHoverHold => ({
    badgeHover: patternBadgeHoverRef.current,
    cardHover: patternCardHoverRef.current,
    readoutDrag: patternReadoutDragRef.current != null,
    cardDrag: patternCardDragRef.current,
  }), []);

  const cancelPatternHoverHide = useCallback(() => {
    if (patternHoverHideTimerRef.current != null) {
      window.clearTimeout(patternHoverHideTimerRef.current);
      patternHoverHideTimerRef.current = null;
    }
  }, []);

  const schedulePatternHoverHide = useCallback(() => {
    cancelPatternHoverHide();
    patternHoverHideTimerRef.current = window.setTimeout(() => {
      patternHoverHideTimerRef.current = null;
      if (patternHoverHeld(patternHold())) return;
      setPatternHover((hover) => (hover ? null : hover));
    }, PATTERN_HOVER_HIDE_MS);
  }, [cancelPatternHoverHide, patternHold]);

  const runGuideSync = () => {
    const bag = bagRef.current;
    if (!bag) return;
    syncGuides(bag, propsRef.current.guides, hostRef.current?.clientHeight ?? 0);
  };

  const cancelScheduledGuideSync = () => {
    cancelGuideSyncRef.current?.();
    cancelGuideSyncRef.current = null;
  };

  const onSelect = props.onSelect;
  useEffect(() => {
    onSelect(selectedId);
  }, [selectedId, onSelect]);

  useEffect(() => {
    if (props.selectedId === undefined) return;
    setSelectedId(props.selectedId);
  }, [props.selectedId]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let detach = () => {};
    let rangeTimer: ReturnType<typeof setTimeout> | null = null;
    void import("lightweight-charts").then((lwc) => {
      if (disposed || !hostRef.current) return;
      const chart = lwc.createChart(hostRef.current, {
        autoSize: true,
        layout: { background: { type: lwc.ColorType.Solid, color: "rgba(0,0,0,0)" }, textColor: CHART_TEXT, fontSize: 12 },
        grid: { vertLines: { color: CHART_GRID }, horzLines: { color: CHART_GRID } },
        crosshair: { mode: lwc.CrosshairMode.Normal },
        rightPriceScale: {
          borderColor: CHART_BORDER,
          mode: propsRef.current.logScale ? lwc.PriceScaleMode.Logarithmic : lwc.PriceScaleMode.Normal,
        },
        timeScale: {
          borderColor: CHART_BORDER,
          timeVisible: typeof propsRef.current.model.candles[0]?.time === "number",
          secondsVisible: false,
          rightOffset: 0,
          fixRightEdge: false,
          ignoreWhitespaceIndices: false,
        },
      });
      const line = (color: string, width: 1 | 2 | 3 | 4) =>
        chart.addSeries(lwc.LineSeries, {
          color,
          lineWidth: width,
          priceLineVisible: false,
          lastValueVisible: true,
          crosshairMarkerVisible: false,
        });
      const candles = chart.addSeries(lwc.CandlestickSeries, {
        upColor: CANDLE_UP,
        downColor: CANDLE_DOWN,
        borderUpColor: CANDLE_UP,
        borderDownColor: CANDLE_DOWN,
        wickUpColor: CANDLE_UP,
        wickDownColor: CANDLE_DOWN,
        priceLineVisible: true,
        priceLineSource: lwc.PriceLineSource.LastBar,
      });
      const volume = chart.addSeries(lwc.HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "volume",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const volumeAvg = chart.addSeries(lwc.LineSeries, {
        color: "#FBBF24",
        lineWidth: 2,
        priceScaleId: "volume",
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const bag: ChartBag = {
        lwc,
        chart,
        candles,
        volume,
        volumeAvg,
        ma: Array.from({ length: MAX_MA_LINES }, () => line("#ffffff", 2)),
        conversion: line("#2962FF", 2),
        base: line("#E53935", 2),
        spanA: line("#A5D6A7", 2),
        spanB: line("#EF9A9A", 2),
        lagging: line("#9CCC65", 2),
        bbMid: line("#FFC107", 2),
        bbUp: line("#FFC107", 2),
        bbLo: line("#FFC107", 2),
        bmsbSma: line("#FFB300", 2),
        bmsbEma: line("#00E676", 2),
        vwap: line("#FFEB3B", 2),
        markers: lwc.createSeriesMarkers(candles, []),
        priceLines: [],
        guideLines: [],
        guideKey: "",
        fitted: false,
        padKey: "",
      };
      bagRef.current = bag;
      setReady((n) => n + 1);
      const reportRange = () => {
        const range = chart.timeScale().getVisibleLogicalRange();
        const height = hostRef.current?.clientHeight ?? 0;
        if (!range || !propsRef.current.onVisibleRange) return;
        if (rangeTimer) clearTimeout(rangeTimer);
        rangeTimer = setTimeout(() => {
          propsRef.current.onVisibleRange({ from: range.from, to: range.to, height });
        }, 150);
      };
      const onCross = (param: { logical?: number }) => {
        propsRef.current.onHover(param.logical == null ? null : Math.round(param.logical));
        paintRef.current();
      };
      chart.subscribeCrosshairMove(onCross);
      const onRange = () => {
        paintRef.current();
        reportRange();
        runGuideSync();
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
      paintRef.current();
      detach = () => {
        chart.unsubscribeCrosshairMove(onCross);
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
        chart.remove();
        bagRef.current = null;
      };
    });
    return () => {
      disposed = true;
      if (rangeTimer) clearTimeout(rangeTimer);
      cancelScheduledGuideSync();
      detach();
    };
  }, []);

  useEffect(() => {
    const bag = bagRef.current;
    if (!bag) return;
    const { model, colors, settingsVisible } = props;
    const guard = (name: string, apply: () => void) => {
      try {
        apply();
      } catch (error) {
        console.error("chart series", name, error);
      }
    };
    guard("candles", () => bag.candles.setData(gcandCandleData(model.candleData, props.homilyGcand) as never));
    guard("volume", () => {
      const surge = props.marketSurge;
      const bars = surge?.volumeBars ?? model.volume;
      const volumeOn = surge?.showVolume ? true : settingsVisible.volume;
      bag.volume.setData(
        bars.map((bar) => {
          if (surge?.showVolume) return bar;
          const show = bar.up ? settingsVisible.volumeUp : settingsVisible.volumeDown;
          return show ? bar : { ...bar, value: 0 };
        }) as never,
      );
      bag.volume.applyOptions({ visible: volumeOn });
      bag.volumeAvg.setData((surge?.volumeAvg ?? []) as never);
      bag.volumeAvg.applyOptions({ visible: Boolean(surge?.showVolume && surge.volumeAvg.length > 0) });
    });
    for (let i = 0; i < bag.ma.length; i++) {
      const series = model.mas[i];
      const show = Boolean(series) && settingsVisible.ma[i] === true;
      guard(`ma-${i}`, () => {
        bag.ma[i]!.setData((series ?? []) as never);
        bag.ma[i]!.applyOptions({
          color: colors.ma[i] ?? "#ffffff",
          lineWidth: colors.maWidth[i] ?? 2,
          visible: show,
          lastValueVisible: show,
        });
      });
    }
    guard("conversion", () => applyLine(bag.conversion, model.conversion, colors.conversion, colors.conversionWidth, settingsVisible.conversion));
    guard("base", () => applyLine(bag.base, model.base, colors.base, colors.baseWidth, settingsVisible.base));
    guard("spanA", () => applyLine(bag.spanA, model.spanA, colors.spanA, colors.spanAWidth, settingsVisible.spanA));
    guard("spanB", () => applyLine(bag.spanB, model.spanB, colors.spanB, colors.spanBWidth, settingsVisible.spanB));
    guard("lagging", () => applyLine(bag.lagging, model.lagging, colors.lagging, colors.laggingWidth, settingsVisible.lagging));
    guard("bbMid", () => applyLine(bag.bbMid, model.bbMid, colors.bbMid, colors.bbMidWidth, settingsVisible.bbMid));
    guard("bbUp", () => applyLine(bag.bbUp, model.bbUp, colors.bbUp, colors.bbUpWidth, settingsVisible.bbUp));
    guard("bbLo", () => applyLine(bag.bbLo, model.bbLo, colors.bbLo, colors.bbLoWidth, settingsVisible.bbLo));
    guard("bmsbSma", () => applyLine(bag.bmsbSma, model.bmsbSma, colors.bmsbSma, colors.bmsbSmaWidth, settingsVisible.bmsbSma));
    guard("bmsbEma", () => applyLine(bag.bmsbEma, model.bmsbEma, colors.bmsbEma, colors.bmsbEmaWidth, settingsVisible.bmsbEma));
    guard("vwap", () => applyLine(bag.vwap, model.vwap, colors.vwap, colors.vwapWidth, settingsVisible.vwap));
    guard("scale", () => {
      const volumeOn = props.marketSurge?.showVolume ? true : settingsVisible.volume;
      bag.chart.priceScale("right").applyOptions({
        scaleMargins: { top: 0.08, bottom: volumeOn ? 0.22 : 0.08 },
        mode: props.logScale ? bag.lwc.PriceScaleMode.Logarithmic : bag.lwc.PriceScaleMode.Normal,
      });
      bag.chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 }, mode: bag.lwc.PriceScaleMode.Normal });
    });
    guard("strikes", () => {
      for (const line of bag.priceLines) bag.candles.removePriceLine(line);
      bag.priceLines = [];
      bag.markers.setMarkers([]);
      if (!props.bookVisible || !props.book) return;
      for (const strike of props.book.strikes) {
        if (strike.quantity === 0 || !Number.isFinite(strike.strike)) continue;
        const mark = strikeMark(strike.right, strike.quantity);
        bag.priceLines.push(
          bag.candles.createPriceLine({
            price: strike.strike,
            color: mark.color,
            lineWidth: 2,
            lineStyle: bag.lwc.LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${mark.label} ${strike.strike}`,
          }),
        );
      }
    });
    guard("guides", () => {
      cancelScheduledGuideSync();
      cancelGuideSyncRef.current = syncGuidesAfterVisibleRange(() => {
        applyDesktopProfilePadding(
          bag,
          hostRef.current,
          props.profileVisible,
          model.candles.length,
          overlayContentEnd(model, props.settingsVisible),
          !bag.fitted,
          props.patternsVisible,
        );
      }, runGuideSync);
    });
    paintRef.current();
    return () => {
      cancelScheduledGuideSync();
    };
  }, [ready, props.model, props.colors, props.settingsVisible, props.book, props.bookVisible, props.logScale, props.homilyGcand, props.profileVisible, props.marketSurge, props.patterns, props.patternsVisible, props.showCallouts]);

  useEffect(() => {
    const bag = bagRef.current;
    if (!bag) return;
    cancelScheduledGuideSync();
    cancelGuideSyncRef.current = scheduleGuideSync(runGuideSync);
    return () => {
      cancelScheduledGuideSync();
    };
  }, [ready, props.guides]);

  paintRef.current = () => {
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
    const current = propsRef.current;
    if (current.sessionShades.length > 0) {
      const scale = bag.chart.timeScale();
      const spacing = scale.options().barSpacing;
      paintSessionShades(
        ctx,
        current.sessionShades,
        (time) => {
          try {
            return scale.timeToCoordinate(time as never);
          } catch {
            return null;
          }
        },
        typeof spacing === "number" ? spacing / 2 : 4,
        scale.width(),
        height,
      );
    }
    paintExpiryLines(
      ctx,
      current.expiryGuides,
      (time) => coordinateForTime(bag, time, current),
      bag.chart.timeScale().width(),
      height,
    );
    const p: Projector = {
      width,
      height,
      plotWidth: bag.chart.timeScale().width(),
      x: (time) => coordinateForTime(bag, time, current),
      y: (price) => bag.candles.priceToCoordinate(price),
    };
    if (current.settingsVisible.bmsbFill) paintBands(ctx, current.model.bmsbFill, "rgba(0, 230, 118, 0.16)", p);
    if (current.settingsVisible.bbFill) paintBands(ctx, current.model.bbFill, "rgba(255, 193, 7, 0.14)", p);
    if (current.settingsVisible.cloud) paintCloud(ctx, current.model.cloud, p);
    if (current.homilyRibbon) paintBbeRibbon(ctx, current.homilyRibbon, current.model.times, p);
    if (current.homilySqueeze.length > 0) paintSqueezeZones(ctx, current.homilySqueeze, p);
    if (current.homilyHvn.length > 0) paintHvnRays(ctx, current.homilyHvn, p);
    if (current.homilyCyq) paintChipDistribution(ctx, current.homilyCyq, p);
    if (current.marketSurge) {
      if (current.marketSurge.showPivot) paintPivotBuyZone(ctx, current.marketSurge.zone, true, p);
      if (current.marketSurge.rs.length > 1) paintRelativeStrength(ctx, current.marketSurge.rs, p);
      if (current.marketSurge.swings.length > 0) paintSwingLabels(ctx, current.marketSurge.swings, p);
      if (current.marketSurge.earnings.length > 0) paintEarningsMarkers(ctx, current.marketSurge.earnings, p);
    }
    if (current.patternsVisible && current.patterns.length > 0) {
      const lastBar = current.model.candles[current.model.candles.length - 1];
      paintPatterns(ctx, current.patterns, p, {
        lastTime: lastBar?.time,
        lastClose: lastBar?.close,
        interval: current.interval,
        showCallouts: current.showCallouts !== false,
      });
    }
    if (current.profileVisible && current.profile) {
      paintProfile(
        ctx,
        current.profile,
        current.profileUp,
        current.profileDown,
        p,
        {
          up: current.settingsVisible.profileUp,
          down: current.settingsVisible.profileDown,
        },
        current.profileOpacity / 100,
      );
    }
    const drawings = current.drawingsHidden ? [] : drawingsOnChart(current.drawings);
    const pending = draftRef.current;
    const preview = pending && pending.kind === current.tool ? previewDrawing(pending, current.pen) : null;
    paintDrawings(ctx, preview ? drawings.concat(preview) : drawings, selectedId, p);
  };

  function projector(): Projector | null {
    const bag = bagRef.current;
    const host = hostRef.current;
    if (!bag || !host) return null;
    return {
      width: host.clientWidth,
      height: host.clientHeight,
      plotWidth: bag.chart.timeScale().width(),
      x: (time) => coordinateForTime(bag, time, propsRef.current),
      y: (price) => bag.candles.priceToCoordinate(price),
    };
  }

  function pointAt(x: number, y: number): DrawPoint | null {
    const bag = bagRef.current;
    const current = propsRef.current;
    if (!bag) return null;
    const price = bag.candles.coordinateToPrice(y);
    if (price == null || !Number.isFinite(price)) return null;
    const fromScale = scaleTime(bag.chart.timeScale().coordinateToTime(x));
    let best = fromScale == null ? null : nearestSeriesTime(current.model.times, fromScale);
    if (best == null) {
      const logical = bag.chart.timeScale().coordinateToLogical(x);
      if (logical == null || !Number.isFinite(logical)) return null;
      best = drawTimeFromLogical(current.model.times, logical, current.interval);
    }
    if (best == null) return null;
    let next = Number(price);
    if (current.magnet) {
      const bar = current.model.candles.find((item) => item.time === best) ?? nearestBar(current.model, best);
      if (bar) next = snapToOhlc(next, bar, (value) => bag.candles.priceToCoordinate(value));
    }
    return { time: best, price: next };
  }

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let drag: { id: string; anchor: "a" | "b" | "c" | "body"; start: DrawPoint; orig: Drawing } | null = null;
    let arm: { x: number; y: number } | null = null;

    function local(event: PointerEvent) {
      const rect = host!.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function onDown(event: PointerEvent) {
      if (event.button !== 0) return;
      const target = event.target;
      if (target instanceof Element && target.closest("[data-pattern-readout], [data-pattern-hover-card], [data-pattern-badge], [data-pattern-fresh-alert]")) {
        return;
      }
      const current = propsRef.current;
      const pos = local(event);
      const p = projector();
      const hit = p && !current.drawingsHidden ? hitTestDrawings(current.drawings, pos.x, pos.y, p) : null;
      if (current.tool === "delete" && hit && !current.locked) {
        event.preventDefault();
        event.stopPropagation();
        current.onDrawingsChange(current.drawings.filter((drawing) => drawing.id !== hit.id));
        setSelectedId(null);
        return;
      }
      if ((current.tool === "crosshair" || current.tool === "delete") && hit?.anchor && !current.locked) {
        const orig = current.drawings.find((drawing) => drawing.id === hit.id);
        if (!orig) return;
        event.preventDefault();
        event.stopPropagation();
        const start = pointAt(pos.x, pos.y);
        if (!start) return;
        drag = { id: hit.id, anchor: hit.anchor, start, orig };
        setSelectedId(hit.id);
        return;
      }
      if (current.tool === "crosshair" || current.tool === "delete") {
        arm = pos;
        return;
      }
      if (current.locked) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const point = pointAt(pos.x, pos.y);
      if (!point) return;
      place(point, pos);
    }

    function onMove(event: PointerEvent) {
      const pos = local(event);
      if (drag) {
        const point = pointAt(pos.x, pos.y);
        if (!point) return;
        const current = propsRef.current;
        const moved = moveDrawing(drag.orig, drag.anchor, drag.start, point, current.model.times, current.interval);
        current.onDrawingsChange(current.drawings.map((drawing) => (drawing.id === drag!.id ? moved : drawing)));
        return;
      }
      const pending = draftRef.current;
      if (!pending) return;
      const point = pointAt(pos.x, pos.y);
      setDraft({ ...pending, cursor: point });
    }

    function onUp(event: PointerEvent) {
      if (drag) {
        drag = null;
        return;
      }
      if (!arm) return;
      const pos = local(event);
      const moved = Math.hypot(pos.x - arm.x, pos.y - arm.y);
      arm = null;
      if (moved > 5) return;
      const p = projector();
      const current = propsRef.current;
      const hit = p && !current.drawingsHidden ? hitTestDrawings(current.drawings, pos.x, pos.y, p) : null;
      setSelectedId(hit?.id ?? null);
    }

    host.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      host.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  function place(point: DrawPoint, pos: { x: number; y: number }) {
    const current = propsRef.current;
    const pending = draftRef.current;
    const style = current.pen;
    if (current.tool === "hline") {
      commit({ id: crypto.randomUUID(), type: "hline", a: point, ...style });
      return;
    }
    if (current.tool === "text") {
      setTextAt({ point, x: pos.x, y: pos.y });
      setTextValue("");
      return;
    }
    if (current.tool === "channel") {
      if (!pending || pending.kind !== "channel") {
        setDraft({ kind: "channel", a: point, b: null, cursor: null });
        return;
      }
      if (!pending.b) {
        setDraft({ kind: "channel", a: pending.a, b: point, cursor: null });
        return;
      }
      commit({ id: crypto.randomUUID(), type: "channel", a: pending.a, b: pending.b, c: point, ...style });
      setDraft(null);
      return;
    }
    if (current.tool === "trend" || current.tool === "ray" || current.tool === "fib" || current.tool === "measure") {
      if (!pending || pending.kind !== current.tool) {
        setDraft({ kind: current.tool, a: point, cursor: null });
        return;
      }
      if (current.tool === "trend") {
        commit({ id: crypto.randomUUID(), type: "trend", a: pending.a, b: point, ...style, extend: current.trendExtend });
      } else {
        commit({ id: crypto.randomUUID(), type: current.tool, a: pending.a, b: point, ...style });
      }
      setDraft(null);
    }
  }

  function commit(drawing: Drawing) {
    const current = propsRef.current;
    current.onDrawingsChange(current.drawings.concat(drawing));
    setSelectedId(drawing.id);
    current.onFinished();
    paintRef.current();
  }

  useEffect(() => {
    paintRef.current();
  }, [draft, selectedId, props.drawings, props.drawingsHidden, props.model, props.profile, props.profileVisible, props.profileOpacity, props.sessionShades, props.expiryGuides, props.homilyRibbon, props.homilyHvn, props.homilyCyq, props.homilySqueeze]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => {
      const bag = bagRef.current;
      if (!bag) return;
      applyDesktopProfilePadding(
        bag,
        host,
        propsRef.current.profileVisible,
        propsRef.current.model.candles.length,
        overlayContentEnd(propsRef.current.model, propsRef.current.settingsVisible),
        false,
        propsRef.current.patternsVisible,
      );
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [ready]);

  const refreshPatternLayouts = () => {
    const host = hostRef.current;
    const current = propsRef.current;
    const p = projector();
    if (!host || !p || !current.patternsVisible || current.patterns.length === 0) {
      setPatternLayouts((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    setPatternLayouts(layoutPatternHits(current.patterns, p));
  };

  useEffect(() => {
    setPatternReadoutOffset({ dx: 0, dy: 0 });
    setPatternCardOffset({ dx: 0, dy: 0 });
  }, [props.ticker, props.interval]);

  useEffect(() => {
    if (!props.patternsVisible) {
      setPatternLayouts([]);
      cancelPatternHoverHide();
      setPatternHover(null);
      return;
    }
    const host = hostRef.current;
    if (!host) return;
    let frame = 0;
    let last = "";
    const tick = () => {
      const bag = bagRef.current;
      if (bag) {
        const range = bag.chart.timeScale().getVisibleLogicalRange();
        const sample = propsRef.current.model.candles[propsRef.current.model.candles.length - 1];
        const y = sample ? bag.candles.priceToCoordinate(sample.close) : null;
        const key = `${range?.from ?? ""}:${range?.to ?? ""}:${y ?? ""}:${host.clientWidth}x${host.clientHeight}:${propsRef.current.patterns.map((pattern) => pattern.id).join(",")}`;
        if (key !== last) {
          last = key;
          paintRef.current();
          syncGuides(bag, propsRef.current.guides, host.clientHeight);
          refreshPatternLayouts();
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    const onPatternPointer = (event: PointerEvent) => {
      paintRef.current();
      const hold = patternHold();
      if (patternHoverHeld(hold) || isPatternOverlayTarget(event.target)) {
        cancelPatternHoverHide();
        return;
      }
      if (patternPointerClearsHover(event.buttons, hold)) {
        cancelPatternHoverHide();
        setPatternHover((current) => (current ? null : current));
        return;
      }
      const current = propsRef.current;
      const p = projector();
      if (!p || !current.patternsVisible || current.patterns.length === 0) {
        schedulePatternHoverHide();
        return;
      }
      const rect = host.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const hit = hitTestPatternLayouts(layoutPatternHits(current.patterns, p), x, y);
      if (!hit) {
        schedulePatternHoverHide();
        return;
      }
      cancelPatternHoverHide();
      setPatternHover((hover) => {
        if (hover && hover.id === hit.pattern.id && hover.x === x && hover.y === y) return hover;
        return { id: hit.pattern.id, x, y };
      });
    };
    const onPatternLeave = () => {
      if (patternHoverHeld(patternHold())) return;
      schedulePatternHoverHide();
    };
    const repaint = () => paintRef.current();
    host.addEventListener("pointermove", onPatternPointer);
    host.addEventListener("pointerleave", onPatternLeave);
    host.addEventListener("wheel", repaint, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      cancelPatternHoverHide();
      host.removeEventListener("pointermove", onPatternPointer);
      host.removeEventListener("pointerleave", onPatternLeave);
      host.removeEventListener("wheel", repaint);
    };
  }, [ready, props.patternsVisible, props.patterns, props.showCallouts, cancelPatternHoverHide, schedulePatternHoverHide, patternHold]);

  return (
    <div
      ref={hostRef}
      className="absolute inset-0 overflow-hidden"
      data-chart-stage
      style={{ background: CHART_BG, containerType: "inline-size" }}
    >
      <ChartWatermark symbol={props.ticker} />
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-10" />
      {props.patternsVisible
        ? props.patterns
            .filter(
              (pattern) =>
                pattern.freshSignal && !dismissedAlerts.includes(patternAlertDismissId(props.ticker, pattern.id)),
            )
            .slice(0, 1)
            .map((pattern) => (
              <PatternSignalCard
                key={`alert-${pattern.id}`}
                pattern={pattern}
                onDismiss={() => {
                  dismissPatternAlert(patternAlertDismissId(props.ticker, pattern.id));
                  setPatternHover(null);
                }}
              />
            ))
        : null}
      {props.patternsVisible
        ? patternLayouts.map((layout) =>
            layout.badge ? (
              <button
                key={layout.id}
                type="button"
                data-pattern-badge={layout.id}
                aria-label={`${layout.badge.text}. Hover for explanation`}
                className="pointer-events-auto absolute z-20 cursor-help rounded border border-transparent bg-transparent"
                style={{ left: layout.badge.x, top: layout.badge.y, width: layout.badge.width, height: layout.badge.height }}
                onMouseEnter={(event) => {
                  cancelPatternHoverHide();
                  patternBadgeHoverRef.current = true;
                  const host = hostRef.current;
                  const rect = host?.getBoundingClientRect();
                  const x = rect ? event.clientX - rect.left : layout.badge!.x;
                  const y = rect ? event.clientY - rect.top : layout.badge!.y;
                  setPatternHover({ id: layout.id, x, y });
                }}
                onMouseLeave={(event) => {
                  patternBadgeHoverRef.current = false;
                  if (
                    shouldKeepPatternHoverOnLeave({
                      relatedTarget: event.relatedTarget,
                      hold: patternHold(),
                    })
                  ) {
                    return;
                  }
                  schedulePatternHoverHide();
                }}
              />
            ) : null,
          )
        : null}
      {props.patternsVisible && props.patterns[0]
        ? (() => {
            const host = hostRef.current;
            const pattern = props.patterns[0]!;
            const layout = patternLayouts.find((item) => item.id === pattern.id) ?? patternLayouts[0];
            const viewport = { width: host?.clientWidth ?? 800, height: host?.clientHeight ?? 480 };
            const readoutSize = patternReadoutSize(viewport);
            const plotRight = projector()?.plotWidth;
            const cupOnChart = props.patterns.some((item) => item.kind === "cup-handle");
            const origin = cupOnChart
              ? { left: 12, top: Math.max(8, viewport.height - readoutSize.height - 52) }
              : placePatternReadout(layout?.badge ?? null, readoutSize, viewport, plotRight);
            const placed = applyOverlayOffset(origin, patternReadoutOffset, readoutSize, viewport);
            return (
              <div
                data-pattern-readout
                className="pointer-events-auto absolute z-20 max-w-[min(640px,92%)] cursor-grab rounded border border-zinc-400 bg-[#131722]/95 px-2 py-1 text-sm text-zinc-100 active:cursor-grabbing"
                style={{ left: placed.left, top: placed.top, maxWidth: readoutSize.width }}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelPatternHoverHide();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  patternReadoutDragRef.current = {
                    startX: event.clientX,
                    startY: event.clientY,
                    orig: patternReadoutOffset,
                  };
                  patternBadgeHoverRef.current = true;
                  setPatternHover({ id: pattern.id, x: placed.left, y: placed.top });
                }}
                onPointerMove={(event) => {
                  const drag = patternReadoutDragRef.current;
                  if (!drag) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setPatternReadoutOffset(
                    overlayDragOffset(drag.orig, { x: drag.startX, y: drag.startY }, { x: event.clientX, y: event.clientY }),
                  );
                }}
                onPointerUp={(event) => {
                  patternReadoutDragRef.current = null;
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }}
                onMouseEnter={() => {
                  cancelPatternHoverHide();
                  patternBadgeHoverRef.current = true;
                  setPatternHover({ id: pattern.id, x: placed.left, y: placed.top + PATTERN_READOUT_HEIGHT });
                }}
                onMouseLeave={(event) => {
                  if (patternReadoutDragRef.current) return;
                  patternBadgeHoverRef.current = false;
                  if (
                    shouldKeepPatternHoverOnLeave({
                      relatedTarget: event.relatedTarget,
                      hold: patternHold(),
                    })
                  ) {
                    return;
                  }
                  schedulePatternHoverHide();
                }}
              >
                <PatternChartReadout
                  text={patternReadout(pattern)}
                  index={props.patternIndex ?? 0}
                  count={props.patternCount ?? props.patterns.length}
                  muted={Boolean(props.patternMuted)}
                  bubblesHidden={props.showCallouts === false}
                  onStep={(delta) => props.onPatternStep?.(delta)}
                  onToggleMute={() => props.onTogglePatternMute?.()}
                  onToggleBubbles={() => props.onToggleCallouts?.()}
                />
              </div>
            );
          })()
        : null}
      {props.patternsVisible && patternHover
        ? (() => {
            const pattern = props.patterns.find((item) => item.id === patternHover.id);
            const host = hostRef.current;
            if (!pattern || !host) return null;
            const layout = patternLayouts.find((item) => item.id === pattern.id);
            const anchor = layout?.badge
              ? { x: layout.badge.x, y: layout.badge.y + layout.badge.height }
              : { x: patternHover.x, y: patternHover.y };
            return (
              <PatternHoverCard
                pattern={pattern}
                anchor={anchor}
                viewport={{ width: host.clientWidth, height: host.clientHeight }}
                offset={patternCardOffset}
                onOffsetChange={setPatternCardOffset}
                onHoverChange={(hovering) => {
                  patternCardHoverRef.current = hovering;
                  if (hovering) {
                    cancelPatternHoverHide();
                    return;
                  }
                  if (patternCardDragRef.current || patternHoverHeld(patternHold())) return;
                  schedulePatternHoverHide();
                }}
                onDragChange={(dragging) => {
                  patternCardDragRef.current = dragging;
                  if (dragging) {
                    cancelPatternHoverHide();
                    patternCardHoverRef.current = true;
                    return;
                  }
                  if (!patternHoverHeld(patternHold())) schedulePatternHoverHide();
                }}
              />
            );
          })()
        : null}
      <button
        type="button"
        aria-pressed={props.logScale}
        aria-label="Logarithmic price scale"
        title={props.logScale ? "Logarithmic price scale" : "Linear price scale"}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={props.onToggleLog}
        className={
          "absolute bottom-1 right-1 z-20 h-5 rounded border px-1.5 text-[10px] font-semibold lowercase tracking-wide " +
          (props.logScale ? "border-zinc-200 bg-zinc-800 text-zinc-100" : "border-zinc-500 bg-zinc-950 text-zinc-300")
        }
      >
        log
      </button>
      {textAt ? (
        <form
          className="absolute z-20"
          style={{ left: textAt.x, top: textAt.y }}
          onSubmit={(event) => {
            event.preventDefault();
            const text = textValue.trim();
            if (text) commit({ id: crypto.randomUUID(), type: "text", a: textAt.point, text, ...props.pen });
            setTextAt(null);
          }}
        >
          <input
            autoFocus
            value={textValue}
            onChange={(event) => setTextValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setTextAt(null);
            }}
            placeholder="Label"
            className="h-8 w-40 rounded border border-zinc-400 bg-zinc-900 px-2 text-sm text-zinc-100"
            style={{ colorScheme: "dark" }}
          />
        </form>
      ) : null}
    </div>
  );
}

type LineSeries = {
  setData: (data: never) => void;
  applyOptions: (options: { color?: string; lineWidth?: 1 | 2 | 3 | 4; visible?: boolean; lastValueVisible?: boolean }) => void;
};

function gcandColor(kind: GcandColor): string {
  if (kind === "turnUp") return HOMILY_GCAND_TURN_UP;
  if (kind === "turnDown") return HOMILY_GCAND_TURN_DOWN;
  if (kind === "bull") return HOMILY_GCAND_BULL;
  return HOMILY_GCAND_BEAR;
}

/** Recolor candles in place. OHLC values stay the same, so the price scale does not move. */
function gcandCandleData(
  rows: ChartModel["candleData"],
  colors: ReadonlyArray<GcandColor | null> | null,
): ChartModel["candleData"] | Array<ChartModel["candleData"][number] & { color?: string; borderColor?: string; wickColor?: string }> {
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

function applyLine(series: LineSeries, data: Array<{ time: ChartTime; value: number }>, color: string, width: LineWidthSetting, visible: boolean) {
  series.setData(data as never);
  series.applyOptions({ color, lineWidth: width, visible, lastValueVisible: visible });
}

type ChartBag = {
  lwc: typeof import("lightweight-charts");
  chart: import("lightweight-charts").IChartApi;
  candles: import("lightweight-charts").ISeriesApi<"Candlestick">;
  volume: import("lightweight-charts").ISeriesApi<"Histogram">;
  volumeAvg: import("lightweight-charts").ISeriesApi<"Line">;
  ma: Array<import("lightweight-charts").ISeriesApi<"Line">>;
  conversion: import("lightweight-charts").ISeriesApi<"Line">;
  base: import("lightweight-charts").ISeriesApi<"Line">;
  spanA: import("lightweight-charts").ISeriesApi<"Line">;
  spanB: import("lightweight-charts").ISeriesApi<"Line">;
  lagging: import("lightweight-charts").ISeriesApi<"Line">;
  bbMid: import("lightweight-charts").ISeriesApi<"Line">;
  bbUp: import("lightweight-charts").ISeriesApi<"Line">;
  bbLo: import("lightweight-charts").ISeriesApi<"Line">;
  bmsbSma: import("lightweight-charts").ISeriesApi<"Line">;
  bmsbEma: import("lightweight-charts").ISeriesApi<"Line">;
  vwap: import("lightweight-charts").ISeriesApi<"Line">;
  markers: import("lightweight-charts").ISeriesMarkersPluginApi<import("lightweight-charts").Time>;
  priceLines: import("lightweight-charts").IPriceLine[];
  guideLines: import("lightweight-charts").IPriceLine[];
  guideKey: string;
  fitted: boolean;
  padKey: string;
};

const DESKTOP_LOOKBACK = 180;
const DESKTOP_COMPACT_EXTRA = 8;

function overlayContentEnd(model: ChartModel, visible: IndicatorVisibility): number {
  return lastVisibleOverlayIndex(
    model.times,
    model.candles.length,
    [
      visible.conversion ? model.conversion : undefined,
      visible.base ? model.base : undefined,
      visible.spanA ? model.spanA : undefined,
      visible.spanB ? model.spanB : undefined,
      visible.lagging ? model.lagging : undefined,
      visible.bbMid ? model.bbMid : undefined,
      visible.bbUp ? model.bbUp : undefined,
      visible.bbLo ? model.bbLo : undefined,
      visible.bmsbSma ? model.bmsbSma : undefined,
      visible.bmsbEma ? model.bmsbEma : undefined,
      visible.vwap ? model.vwap : undefined,
      ...model.mas.map((series, index) => (visible.ma[index] ? series : undefined)),
    ],
    visible.cloud ? model.cloud : undefined,
  );
}

function applyDesktopProfilePadding(
  bag: ChartBag,
  host: HTMLDivElement | null,
  profileVisible: boolean,
  barCount: number,
  contentEnd: number,
  fit: boolean,
  patternsVisible = false,
) {
  if (!host || barCount <= 1) return;
  const chartWidth = host.clientWidth;
  const plotWidth = bag.chart.timeScale().width();
  const spacing = bag.chart.timeScale().options().barSpacing;
  const padKey = `${profileVisible ? 1 : 0}:${patternsVisible ? 1 : 0}:${chartWidth}:${plotWidth}:${barCount}:${contentEnd}`;
  if (!fit && bag.fitted && bag.padKey === padKey) return;
  const paddingPx = profileVisible ? profilePlotPaddingPx(chartWidth, plotWidth) : undefined;
  const futureBars = patternsVisible ? 12 : 0;
  bag.chart.timeScale().applyOptions(
    paddingPx == null
      ? { rightOffset: futureBars, rightOffsetPixels: 0 }
      : { rightOffset: futureBars, rightOffsetPixels: paddingPx },
  );
  const range = bag.chart.timeScale().getVisibleLogicalRange();
  const last = barCount - 1;
  const atLiveEdge = !range || range.to >= last;
  if (fit || (profileVisible && atLiveEdge) || (!profileVisible && atLiveEdge && bag.fitted)) {
    const next = initialChartVisibleRange({
      barCount,
      lookback: DESKTOP_LOOKBACK,
      compactExtra: DESKTOP_COMPACT_EXTRA,
      profileVisible,
      chartWidth,
      plotWidth,
      barSpacing: typeof spacing === "number" ? spacing : 6,
      contentEnd,
    });
    if (fit || !range) {
      bag.chart.timeScale().setVisibleLogicalRange(next);
    } else {
      bag.chart.timeScale().setVisibleLogicalRange({ from: range.from, to: next.to });
    }
  }
  bag.padKey = padKey;
  if (fit) bag.fitted = true;
}

type GuideLine = { price: number; color: string; title: string };

/**
 * Plain price lines. They are not passed through autoscaleInfoProvider, so they
 * cannot widen the candle scale. A price outside the pane is omitted entirely,
 * which also keeps its label from pinning to the axis edge.
 */
function syncGuides(bag: ChartBag, guides: readonly GuideLine[], plotHeight: number) {
  const visible: GuideLine[] = [];
  if (plotHeight > 0) {
    for (const guide of guides) {
      if (!Number.isFinite(guide.price)) continue;
      const y = bag.candles.priceToCoordinate(guide.price);
      if (y == null || y < 0 || y > plotHeight) continue;
      visible.push(guide);
    }
  }
  const key = visible.map((guide) => `${guide.price}|${guide.color}|${guide.title}`).join(";");
  if (key === bag.guideKey) return;
  bag.guideKey = key;
  for (const line of bag.guideLines) bag.candles.removePriceLine(line);
  bag.guideLines = visible.map((guide) =>
    bag.candles.createPriceLine({
      price: guide.price,
      color: guide.color,
      lineWidth: 2,
      lineStyle: bag.lwc.LineStyle.Dashed,
      axisLabelVisible: true,
      title: guide.title,
    }),
  );
}

function nearestBar(model: ChartModel, time: ChartTime) {
  return model.candles.find((bar) => bar.time === time) ?? null;
}

function scaleTime(raw: unknown): ChartTime | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (raw && typeof raw === "object" && "year" in raw && "month" in raw && "day" in raw) {
    const row = raw as { year: number; month: number; day: number };
    return `${row.year}-${String(row.month).padStart(2, "0")}-${String(row.day).padStart(2, "0")}`;
  }
  return null;
}

function timeOrder(time: ChartTime): number {
  if (typeof time === "number") return time;
  const [y, m, d] = time.split("-").map(Number);
  return Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 1000;
}

function nearestSeriesTime(times: readonly ChartTime[], target: ChartTime): ChartTime | null {
  if (times.length === 0) return null;
  if (times.includes(target)) return target;
  let best = times[0]!;
  let bestDist = Math.abs(timeOrder(best) - timeOrder(target));
  for (const time of times) {
    if (typeof time !== typeof target) continue;
    const dist = Math.abs(timeOrder(time) - timeOrder(target));
    if (dist < bestDist) {
      best = time;
      bestDist = dist;
    }
  }
  return best;
}

function previewDrawing(draft: Draft | null, pen: DrawStyle): Drawing | null {
  if (!draft || !draft.cursor) return null;
  if (draft.kind === "channel") {
    if (!draft.b) return { id: "preview", type: "trend", a: draft.a, b: draft.cursor, ...pen };
    return { id: "preview", type: "channel", a: draft.a, b: draft.b, c: draft.cursor, ...pen };
  }
  return { id: "preview", type: draft.kind, a: draft.a, b: draft.cursor, ...pen };
}

function coordinateForTime(
  bag: ChartBag,
  time: ChartTime,
  current: { model: ChartModel; interval: ChartInterval },
): number | null {
  const first = current.model.times[0];
  // A date string and a unix time are different series clocks. Only an exact
  // same-type bar should take the chart's own time coordinate.
  if (first != null && typeof time === typeof first) {
    try {
      const direct = bag.chart.timeScale().timeToCoordinate(time as never);
      if (direct != null && Number.isFinite(direct)) return direct;
    } catch {
      // Cross-timeframe anchors, off-bar times, and times outside the series fall through.
    }
  }
  const index = drawingLogicalIndex(time, current.model.times, current.interval);
  if (index == null) return null;
  return coordinateFromLogical(index, (logical) => {
    try {
      return bag.chart.timeScale().logicalToCoordinate(logical as never);
    } catch {
      return null;
    }
  });
}

function moveDrawing(
  orig: Drawing,
  anchor: "a" | "b" | "c" | "body",
  start: DrawPoint,
  point: DrawPoint,
  times: readonly ChartTime[],
  interval: ChartInterval,
): Drawing {
  if (anchor !== "body") {
    if (anchor === "a") return { ...orig, a: point };
    if (anchor === "b" && "b" in orig) return { ...orig, b: point };
    if (anchor === "c" && orig.type === "channel") return { ...orig, c: point };
    return orig;
  }
  const dPrice = point.price - start.price;
  const startIndex = drawingLogicalIndex(start.time, times, interval);
  const pointIndex = drawingLogicalIndex(point.time, times, interval);
  const shift = startIndex == null || pointIndex == null ? 0 : Math.round(pointIndex - startIndex);
  const moved = (source: DrawPoint): DrawPoint => shiftDrawingAnchor(source, times, interval, shift, dPrice);
  if (orig.type === "hline" || orig.type === "text") return { ...orig, a: moved(orig.a) };
  if (orig.type === "channel") return { ...orig, a: moved(orig.a), b: moved(orig.b), c: moved(orig.c) };
  return { ...orig, a: moved(orig.a), b: moved(orig.b) };
}
