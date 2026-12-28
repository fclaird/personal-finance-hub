"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { ChartHelpButton, ChartHelpPopup, useChartHelp } from "@/app/components/tvchart/ChartHelpPopup";
import { ChartLegend, type ChartGearId } from "@/app/components/tvchart/ChartLegend";
import { ChartModeSwitcher } from "@/app/components/tvchart/ChartModeSwitcher";
import { ChartSidePanel } from "@/app/components/tvchart/ChartSidePanel";
import { ChartStage } from "@/app/components/tvchart/ChartStage";
import { ChartToolbar } from "@/app/components/tvchart/ChartToolbar";
import { HomilyPanes } from "@/app/components/tvchart/HomilyPanes";
import { MarketSurgeSettings as MarketSurgeSettingsBar, MarketSurgeStats } from "@/app/components/tvchart/MarketSurgeChrome";
import { aggregateCandles, latestSessionBars, regularSessionKey, sessionDate } from "@/lib/charts/bars";
import { bookTickers, type BookOverlay } from "@/lib/charts/bookOverlay";
import { hiddenChartBookSymbols } from "@/lib/charts/chartBookFilter";
import { COST_BASIS_COLOR, costBasisLabel, type StockCostBasis } from "@/lib/charts/costBasis";
import { DEFAULT_DRAW_STYLE, type DrawingDocument, type DrawStyle, type TrendExtend } from "@/lib/charts/drawings";
import { applyChartMode, DEFAULT_CHART_MODE, type ChartMode } from "@/lib/charts/chartMode";
import { chartShortcutAction } from "@/lib/charts/chartShortcuts";
import { chartModeCycleLabel, CHART_OVERLAY_LABEL, cycleChartMode, cycleChartOverlayView } from "@/lib/charts/chartViewCycle";
import { pasteDrawingFromClipboard, storeDrawingClipboard, visiblePriceSpan, type DrawingClipboard } from "@/lib/charts/drawingClipboard";
import { CHART_PREFS_KEY, CHART_PREFS_VERSION, readChartPrefs, writeChartPrefs, type ChartPrefs } from "@/lib/charts/chartPrefs";
import {
  activePivot,
  atr21Percent,
  daysUntil,
  earningsMarkerTimes,
  marketSurgeVolumeFlags,
  nextEarningsDate,
  nonOverlappingPivots,
  pctOff52wHigh,
  relativeStrengthSeries,
  rsReturnBadges,
  shouldShowRelativeStrength,
  swingPivots,
  volVs50dAvgPct,
  volumeSma50,
} from "@/lib/charts/marketSurge/calc";
import { DEFAULT_MARKET_SURGE, type MarketSurgeSettings } from "@/lib/charts/marketSurge/settings";
import { drawingDocumentOnLoad, emptyDrawingDocument, parseDrawingDocument } from "@/lib/charts/drawings";
import { forgetLocalDrawings, localDrawingsFor, mergeLocalDrawings } from "@/lib/charts/localDrawings";
import { extendedSessionShades, filterRegularSession } from "@/lib/charts/extendedHours";
import { extendedHoursLine, regularCloseForChart } from "@/lib/charts/extendedHoursLine";
import { extendedSessionChange, latestExtendedClose, listExtendedPhase, regularCloseFromDaily } from "@/lib/charts/extendedQuote";
import { formatChange, formatPx, sessionBadge } from "@/lib/charts/format";
import { INDICATOR_SETTINGS_KEY, DEFAULT_INDICATORS, homilyDrawn, indicatorVisibility, type IndicatorSettings } from "@/lib/charts/indicatorSettings";
import { computeHomilySuite } from "@/lib/charts/homily/suite";
import { floatSharesFromFundamentals } from "@/lib/charts/homily/floatShares";
import { buildChartModel, candlesFitInterval, expiryGuide, type ExpiryGuide } from "@/lib/charts/model";
import { PICKER_INTERVALS } from "@/lib/charts/intervals";
import { sessionVwap } from "@/lib/charts/indicators";
import type { ChartTool } from "@/lib/charts/tools";
import type { ChartCandle, ChartInterval, ChartQuoteMeta } from "@/lib/charts/types";
import { isIntradayInterval } from "@/lib/charts/bars";
import { visibleCandleSlice, visibleProfileBinCount, volumeProfile } from "@/lib/charts/volumeProfile";
import {
  combinedChartSymbols,
  dayChange,
  exposureSize,
  resolveChartSymbol,
  sortByExposure,
  stepTicker,
  type ChangeMode,
  type DayChange,
} from "@/lib/charts/symbolList";
import type { ListExtendedBadge, PanelRow } from "@/app/components/tvchart/ChartSidePanel";
import { CANDLE_DOWN, CANDLE_UP } from "@/lib/charts/palette";
import { atr14PctFromCandles, detectChartPatternCandidates, parseChartPatterns, type ChartPattern } from "@/lib/charts/patterns";
import { PatternBookAlertCard, type PatternBookAlertView } from "@/app/components/tvchart/PatternBookAlertCard";
import { PatternMutePopup } from "@/app/components/tvchart/PatternMutePopup";
import { patternAlertsForSymbol } from "@/lib/charts/patternHelp";
import {
  commitPatternMuteState,
  emptyPatternMuteState,
  patternIsMuted,
  patternMuteSnapshot,
  readPatternMuteState,
  subscribePatternMute,
  togglePatternDetectionMute,
  visibleMutedAlerts,
} from "@/lib/charts/patternMute";
import {
  commitPatternCalloutPrefs,
  emptyPatternCalloutPrefs,
  patternCalloutPrefsSnapshot,
  readPatternCalloutPrefs,
  subscribePatternCalloutPrefs,
} from "@/lib/charts/patternCalloutPrefs";
import {
  bookAlertCardVisibleForView,
  hideBookAlertCardForView,
  type BookAlertViewHide,
} from "@/lib/charts/patternBookAlertView";
import {
  activeChartPattern,
  clampPatternIndex,
  indexAfterPatternMute,
  steppableChartPatterns,
  stepPatternIndex,
} from "@/lib/charts/patternView";
import { resolveChartInterval } from "@/lib/charts/intervals";

const RECENT_KEY = "fh.chart.recent.v1";

const INTERVALS = PICKER_INTERVALS;

type CandleResponse = {
  ok: boolean;
  error?: string;
  candles?: ChartCandle[];
  meta?: ChartQuoteMeta;
  fromCache?: boolean;
};

export function ChartWorkspace({ ticker }: { ticker: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const symbol = resolveChartSymbol(ticker);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(symbol);
  const [interval, setInterval] = useState<ChartInterval>("1d");
  const [candles, setCandles] = useState<ChartCandle[]>([]);
  const [candleInterval, setCandleInterval] = useState<ChartInterval | null>(null);
  const [meta, setMeta] = useState<ChartQuoteMeta | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [intraday, setIntraday] = useState<ChartCandle[] | null>(null);
  const [dailyCandles, setDailyCandles] = useState<ChartCandle[] | null>(null);
  const [intradayError, setIntradayError] = useState(false);
  const [settings, setSettings] = useState<IndicatorSettings>(DEFAULT_INDICATORS);
  const [document, setDocument] = useState<DrawingDocument>(emptyDrawingDocument());
  const [pen, setPen] = useState<DrawStyle>(DEFAULT_DRAW_STYLE);
  const [tool, setTool] = useState<ChartTool>("crosshair");
  const [magnet, setMagnet] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [gear, setGear] = useState<ChartGearId>(null);
  const [extendedHours, setExtendedHours] = useState(true);
  const [extendedPrices, setExtendedPrices] = useState<Map<string, number>>(new Map());
  const [closes, setCloses] = useState<Map<string, number>>(new Map());
  const [clock, setClock] = useState(() => Date.now());
  const [book, setBook] = useState<BookOverlay | null>(null);
  const [costBasis, setCostBasis] = useState<StockCostBasis | null>(null);
  const [floatShares, setFloatShares] = useState<number | null>(null);
  const [bookSymbols, setBookSymbols] = useState<string[]>([]);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [trendExtend, setTrendExtend] = useState<TrendExtend>("none");
  const [changeMode, setChangeMode] = useState<ChangeMode>("percent");
  const [changes, setChanges] = useState<Map<string, DayChange>>(new Map());
  const [exposure, setExposure] = useState<Map<string, number>>(new Map());
  const [visibleRange, setVisibleRange] = useState<{ from: number; to: number; height: number } | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsTouched = useRef(false);
  const documentRef = useRef(document);
  const navRef = useRef({ symbols: [] as readonly string[], symbol: "" });
  const routerRef = useRef(router);
  const settingsRef = useRef(settings);
  const chartModeRef = useRef<ChartMode>(DEFAULT_CHART_MODE);
  const selectedIdRef = useRef(selectedId);
  const priceSpanRef = useRef(1);
  const clipboardRef = useRef<DrawingClipboard | null>(null);
  const hudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hud, setHud] = useState<string | null>(null);
  const [settingsReady, setSettingsReady] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>(DEFAULT_CHART_MODE);
  const [marketSurge, setMarketSurge] = useState<MarketSurgeSettings>(DEFAULT_MARKET_SURGE);
  const [legendCollapsed, setLegendCollapsed] = useState(false);
  const [spyCandles, setSpyCandles] = useState<ChartCandle[]>([]);
  const [earningsDates, setEarningsDates] = useState<string[]>([]);
  const [bookAlerts, setBookAlerts] = useState<PatternBookAlertView[]>([]);
  const [cachedPatterns, setCachedPatterns] = useState<ChartPattern[] | null>(null);
  const [muteOpen, setMuteOpen] = useState(false);
  const muteJson = useSyncExternalStore(subscribePatternMute, patternMuteSnapshot, () => JSON.stringify(emptyPatternMuteState()));
  const muteState = useMemo(() => readPatternMuteState({ getItem: () => muteJson }), [muteJson]);
  const calloutJson = useSyncExternalStore(
    subscribePatternCalloutPrefs,
    patternCalloutPrefsSnapshot,
    () => JSON.stringify(emptyPatternCalloutPrefs()),
  );
  const calloutPrefs = useMemo(() => readPatternCalloutPrefs({ getItem: () => calloutJson }), [calloutJson]);
  const [patternIndex, setPatternIndex] = useState(0);
  const [viewChartHide, setViewChartHide] = useState<BookAlertViewHide | null>(null);
  const help = useChartHelp();
  useEffect(() => {
    documentRef.current = document;
  }, [document]);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    chartModeRef.current = chartMode;
  }, [chartMode]);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  useEffect(() => {
    return () => {
      if (hudTimer.current) clearTimeout(hudTimer.current);
    };
  }, []);
  useEffect(() => {
    if (ticker.trim()) return;
    router.replace(`/charts/${symbol}`);
  }, [ticker, symbol, router]);

  function applyPrefs(prefs: ChartPrefs) {
    setInterval(prefs.interval);
    setChangeMode(prefs.changeMode);
    setExtendedHours(prefs.extendedHours);
    setMagnet(prefs.magnet);
    setLogScale(prefs.logScale);
    setPen(prefs.pen);
    setTrendExtend(prefs.trendExtend);
    setChartMode(prefs.chartMode);
    setMarketSurge(prefs.marketSurge);
    setLegendCollapsed(prefs.legendCollapsed);
    setSettings(applyChartMode(prefs.indicators, prefs.chartMode));
  }

  useEffect(() => {
    try {
      const prefs = readChartPrefs(localStorage);
      setInterval(prefs.interval);
      setChangeMode(prefs.changeMode);
      setExtendedHours(prefs.extendedHours);
      setMagnet(prefs.magnet);
      setLogScale(prefs.logScale);
      setPen(prefs.pen);
      setTrendExtend(prefs.trendExtend);
      setChartMode(prefs.chartMode);
      setMarketSurge(prefs.marketSurge);
      setLegendCollapsed(prefs.legendCollapsed);
      setSettings(applyChartMode(prefs.indicators, prefs.chartMode));
      const savedRecent = localStorage.getItem(RECENT_KEY);
      if (savedRecent) setRecent(JSON.parse(savedRecent) as string[]);
    } catch {
      /* ignore broken local settings */
    }
    setSettingsReady(true);
    const localBlob = (() => {
      try {
        return localStorage.getItem(CHART_PREFS_KEY) != null || localStorage.getItem(INDICATOR_SETTINGS_KEY) != null;
      } catch {
        return false;
      }
    })();
    if (localBlob) return;
    let cancel = false;
    void fetch("/api/charts/prefs", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; prefs?: unknown }>)
      .then((body) => {
        if (cancel || prefsTouched.current || !body.ok || body.prefs == null) return;
        applyPrefs(readChartPrefs({ getItem: () => JSON.stringify(body.prefs) }));
      })
      .catch(() => {
        /* the local blob still drives the chart */
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    const intervalParam = resolveChartInterval(searchParams.get("interval") ?? "");
    if (intervalParam) setInterval(intervalParam);
    if (searchParams.get("patterns") === "1") {
      setSettings((current) => ({ ...current, patterns: { visible: true } }));
    }
  }, [searchParams]);

  useEffect(() => {
    if (!settingsReady) return;
    const prefs: ChartPrefs = {
      version: CHART_PREFS_VERSION,
      indicators: settings,
      interval,
      extendedHours,
      changeMode,
      magnet,
      logScale,
      pen,
      trendExtend,
      chartMode,
      marketSurge,
      legendCollapsed,
    };
    writeChartPrefs(localStorage, prefs);
    if (prefsTimer.current) clearTimeout(prefsTimer.current);
    prefsTimer.current = setTimeout(() => {
      void fetch("/api/charts/prefs", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(prefs),
      });
    }, 400);
  }, [settings, settingsReady, interval, changeMode, extendedHours, magnet, logScale, pen, trendExtend, chartMode, marketSurge, legendCollapsed]);

  useEffect(() => {
    void fetch("/api/charts/watchlist", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; symbols?: string[] }>)
      .then((body) => {
        if (body.ok) setWatchlist(body.symbols ?? []);
      })
      .catch(() => setWatchlist([]));
  }, []);

  useEffect(() => {
    let cancel = false;
    void fetch("/api/charts/patterns/alerts", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; alerts?: PatternBookAlertView[] }>)
      .then((body) => {
        if (!cancel && body.ok) setBookAlerts(body.alerts ?? []);
      })
      .catch(() => {
        if (!cancel) setBookAlerts([]);
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!symbol || (interval !== "1d" && interval !== "1wk")) {
      setCachedPatterns(null);
      return;
    }
    let cancel = false;
    const query = new URLSearchParams({ symbol, interval });
    void fetch(`/api/charts/patterns/alerts?${query.toString()}`, { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; patterns?: unknown }>)
      .then((body) => {
        if (cancel) return;
        if (!body.ok) {
          setCachedPatterns(null);
          return;
        }
        const parsed = parseChartPatterns(body.patterns);
        setCachedPatterns(parsed.length > 0 ? parsed : null);
      })
      .catch(() => {
        if (!cancel) setCachedPatterns(null);
      });
    return () => {
      cancel = true;
    };
  }, [symbol, interval, candles]);

  useEffect(() => {
    if (!symbol) return;
    setQuery(symbol);
    setRecent((prev) => {
      const next = [symbol, ...prev.filter((item) => item !== symbol)].slice(0, 8);
      if (settingsReady) localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, [symbol, settingsReady]);

  useEffect(() => {
    if (!symbol || !settingsReady) return;
    let cancel = false;
    setLoading(true);
    setError(null);
    void fetch(`/api/charts/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}`, { cache: "no-store" })
      .then((response) => response.json() as Promise<CandleResponse>)
      .then((body) => {
        if (cancel) return;
        if (!body.ok || !body.candles) {
          setCandles([]);
          setCandleInterval(null);
          setError(body.error ?? "No candles");
          return;
        }
        setCandles(body.candles);
        setCandleInterval(interval);
        setMeta(body.meta ?? null);
        setFromCache(Boolean(body.fromCache));
      })
      .catch((reason: unknown) => {
        if (!cancel) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [symbol, interval, settingsReady]);

  useEffect(() => {
    if (!symbol) return;
    let cancel = false;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    void fetch(`/api/charts/drawings?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok: boolean; document?: unknown }>)
      .then((body) => {
        if (cancel) return;
        const server = parseDrawingDocument(body.document) ?? emptyDrawingDocument();
        let next = server;
        try {
          const local = localDrawingsFor(localStorage, symbol);
          const merged = mergeLocalDrawings(server, local);
          next = merged.document;
          if (local) {
            if (merged.migrated) {
              void fetch("/api/charts/drawings", {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ symbol, document: merged.document }),
              }).then((response) => {
                if (response.ok) forgetLocalDrawings(localStorage, symbol);
              });
            } else {
              forgetLocalDrawings(localStorage, symbol);
            }
          }
        } catch {
          next = server;
        }
        setDocument(drawingDocumentOnLoad(next));
      })
      .catch(() => {
        if (!cancel) setDocument(emptyDrawingDocument());
      });
    setCostBasis(null);
    setFloatShares(null);
    void fetch(`/api/charts/overlay?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then((response) => response.json() as Promise<BookOverlay & { ok: boolean; costBasis?: StockCostBasis | null; floatShares?: number | null }>)
      .then((body) => {
        if (cancel) return;
        if (!body.ok) {
          setBook(null);
          setCostBasis(null);
          setFloatShares(null);
          return;
        }
        setBook({ symbol: body.symbol, strikes: body.strikes ?? [], expiries: body.expiries ?? [] });
        const basis = body.costBasis;
        setCostBasis(basis && basis.shares > 0 && basis.price > 0 ? basis : null);
        if (typeof body.floatShares === "number" && body.floatShares > 0) {
          setFloatShares(body.floatShares);
          return;
        }
        void fetch(`/api/terminal/company?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
          .then((response) => response.json() as Promise<{ raw?: unknown }>)
          .then((company) => {
            if (cancel) return;
            setFloatShares(floatSharesFromFundamentals(company.raw ?? company).shares);
          })
          .catch(() => {
            if (!cancel) setFloatShares(null);
          });
      })
      .catch(() => {
        if (!cancel) {
          setBook(null);
          setCostBasis(null);
          setFloatShares(null);
        }
      });
    void fetch("/api/positions", { cache: "no-store" })
      .then(
        (response) =>
          response.json() as Promise<{
            ok?: boolean;
            positions?: Array<
              Parameters<typeof bookTickers>[0][number] & {
                accountId?: string | null;
                securityName?: string | null;
                assetType?: string | null;
                quantity?: number | null;
              }
            >;
            accounts?: Array<{
              id: string;
              name?: string | null;
              nickname?: string | null;
              type?: string | null;
              accountBucket?: string | null;
            }>;
          }>,
      )
      .then((body) => {
        if (!cancel && body.ok) {
          const positions = body.positions ?? [];
          const hidden = hiddenChartBookSymbols(positions, body.accounts ?? []);
          setBookSymbols(bookTickers(positions).filter((item) => !hidden.has(item)));
        }
      })
      .catch(() => {
        if (!cancel) setBookSymbols([]);
      });
    return () => {
      cancel = true;
    };
  }, [symbol]);

  const needsDailyMa =
    (settings.maVisible && settings.ma.some((line) => line.visible && (line.basis === "day" || line.basis === "week"))) ||
    (chartMode === "marketsurge" && interval !== "1d");
  const needsIntraday = settings.vwap.visible && !isIntradayInterval(interval);
  useEffect(() => {
    if (!symbol || !needsDailyMa || interval === "1d") {
      setDailyCandles(null);
      return;
    }
    let cancel = false;
    setDailyCandles(null);
    void fetch(`/api/charts/candles?symbol=${encodeURIComponent(symbol)}&interval=1d`, { cache: "no-store" })
      .then((response) => response.json() as Promise<CandleResponse>)
      .then((body) => {
        if (!cancel) setDailyCandles(body.ok && body.candles ? body.candles : []);
      })
      .catch(() => {
        if (!cancel) setDailyCandles([]);
      });
    return () => {
      cancel = true;
    };
  }, [symbol, needsDailyMa, interval]);

  useEffect(() => {
    const needSpy = (chartMode === "marketsurge" && marketSurge.rs) || settings.patterns.visible;
    if (!needSpy || !symbol || symbol === "SPY") {
      setSpyCandles([]);
      return;
    }
    let cancel = false;
    void fetch(`/api/charts/candles?symbol=SPY&interval=1d`, { cache: "no-store" })
      .then((response) => response.json() as Promise<CandleResponse>)
      .then((body) => {
        if (!cancel) setSpyCandles(body.ok && body.candles ? body.candles : []);
      })
      .catch(() => {
        if (!cancel) setSpyCandles([]);
      });
    return () => {
      cancel = true;
    };
  }, [chartMode, marketSurge.rs, settings.patterns.visible, symbol]);

  useEffect(() => {
    if (chartMode !== "marketsurge" || !marketSurge.earnings || !symbol) {
      setEarningsDates([]);
      return;
    }
    let cancel = false;
    void fetch(`/api/charts/earnings?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; dates?: string[] }>)
      .then((body) => {
        if (!cancel) setEarningsDates(body.ok && Array.isArray(body.dates) ? body.dates : []);
      })
      .catch(() => {
        if (!cancel) setEarningsDates([]);
      });
    return () => {
      cancel = true;
    };
  }, [chartMode, marketSurge.earnings, symbol]);
  useEffect(() => {
    if (!symbol || !needsIntraday) return;
    let cancel = false;
    void fetch(`/api/charts/candles?symbol=${encodeURIComponent(symbol)}&interval=5m`, { cache: "no-store" })
      .then((response) => response.json() as Promise<CandleResponse>)
      .then((body) => {
        if (cancel) return;
        setIntradayError(!body.ok || !body.candles?.length);
        setIntraday(body.candles ?? []);
      })
      .catch(() => {
        if (!cancel) setIntradayError(true);
      });
    return () => {
      cancel = true;
    };
  }, [symbol, needsIntraday]);

  useEffect(() => {
    const symbols = [...new Set([...bookSymbols, ...watchlist, ...(symbol ? [symbol] : [])])];
    if (symbols.length === 0) {
      setChanges(new Map());
      return;
    }
    let cancel = false;
    void fetch("/api/quotes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbols }),
    })
      .then((response) => response.json() as Promise<{ ok?: boolean; quotes?: Array<{ symbol: string; last: number | null; close: number | null; change: number | null; extendedPrice?: number | null }> }>)
      .then(async (body) => {
        if (cancel) return;
        const next = new Map<string, DayChange>();
        const nextExtended = new Map<string, number>();
        const nextCloses = new Map<string, number>();
        for (const quote of body.quotes ?? []) {
          const symbolKey = quote.symbol.trim().toUpperCase();
          const samePrint = quote.last != null && quote.close != null && quote.last === quote.close && quote.change == null;
          next.set(symbolKey, samePrint ? { dollars: null, percent: null } : dayChange(quote.last, quote.close));
          if (quote.close != null && quote.close > 0) nextCloses.set(symbolKey, quote.close);
          if (quote.extendedPrice != null && quote.extendedPrice > 0) nextExtended.set(symbolKey, quote.extendedPrice);
        }
        if (listExtendedPhase(new Date()) !== "regular") {
          const missingExtended = symbols.filter((item) => !nextExtended.has(item)).slice(0, 8);
          for (const item of missingExtended) {
            if (cancel) return;
            const response = await fetch(`/api/charts/candles?symbol=${encodeURIComponent(item)}&interval=5m`, { cache: "no-store" });
            const payload = (await response.json()) as CandleResponse;
            const price = latestExtendedClose(payload.candles ?? []);
            if (price != null) nextExtended.set(item, price);
          }
        }
        const today = sessionDate(Date.now() / 1000);
        const missing = symbols.filter((item) => next.get(item)?.percent == null).slice(0, 12);
        for (const item of missing) {
          if (cancel) return;
          const response = await fetch(`/api/charts/candles?symbol=${encodeURIComponent(item)}&interval=1d`, { cache: "no-store" });
          const payload = (await response.json()) as CandleResponse;
          const bars = payload.candles ?? [];
          const last = bars[bars.length - 1];
          const prev = bars[bars.length - 2];
          if (last && prev) next.set(item, dayChange(last.close, prev.close));
          if (!nextCloses.has(item)) {
            const close = regularCloseFromDaily(bars, today);
            if (close != null) nextCloses.set(item, close);
          }
        }
        if (!cancel) {
          setExtendedPrices(nextExtended);
          setCloses(nextCloses);
          setChanges(next);
        }
      })
      .catch(() => {
        if (!cancel) setChanges(new Map());
      });
    return () => {
      cancel = true;
    };
  }, [bookSymbols, watchlist, symbol]);

  useEffect(() => {
    let cancel = false;
    void fetch("/api/exposure", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; exposure?: Array<{ underlyingSymbol: string; spotMarketValue: number; syntheticMarketValue: number }> }>)
      .then((body) => {
        if (cancel || !body.ok) return;
        const next = new Map<string, number>();
        for (const row of body.exposure ?? []) next.set(row.underlyingSymbol.trim().toUpperCase(), exposureSize(row));
        setExposure(next);
      })
      .catch(() => {
        if (!cancel) setExposure(new Map());
      });
    return () => {
      cancel = true;
    };
  }, [bookSymbols]);

  const orderedBook = useMemo(() => sortByExposure(bookSymbols, exposure), [bookSymbols, exposure]);
  const listPhase = listExtendedPhase(new Date(clock));
  function extendedBadge(item: string): ListExtendedBadge | null {
    if (listPhase === "regular") return null;
    const price = extendedPrices.get(item);
    const move = extendedSessionChange(price ?? null, closes.get(item) ?? null);
    if (price == null || !move) return null;
    return { phase: listPhase === "premarket" ? "premarket" : "afterHours", price, percent: move.percent };
  }
  const bookRows: PanelRow[] = orderedBook.map((item) => ({
    symbol: item,
    extended: extendedBadge(item),
    ...(changes.get(item) ?? { dollars: null, percent: null }),
  }));
  const watchRows: PanelRow[] = watchlist.map((item) => ({
    symbol: item,
    extended: extendedBadge(item),
    ...(changes.get(item) ?? { dollars: null, percent: null }),
  }));
  const visibleSymbols = combinedChartSymbols(orderedBook, watchlist);
  useEffect(() => {
    navRef.current = { symbols: visibleSymbols, symbol };
  }, [visibleSymbols, symbol]);

  useEffect(() => {
    setVisibleRange(null);
  }, [symbol, interval]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const aligned = candleInterval === interval && candlesFitInterval(candles, interval);
  const intradayChart = isIntradayInterval(interval);
  const displayCandles = useMemo(() => {
    if (!aligned) return [];
    if (!intradayChart || extendedHours) return candles;
    return filterRegularSession(candles);
  }, [aligned, candles, extendedHours, intradayChart]);
  const sessionShades = useMemo(
    () => (intradayChart && extendedHours ? extendedSessionShades(displayCandles) : []),
    [displayCandles, extendedHours, intradayChart],
  );
  const guides = useMemo(() => {
    const lines: Array<{ price: number; color: string; title: string }> = [];
    if (settings.costBasis.visible && costBasis) {
      lines.push({ price: costBasis.price, color: COST_BASIS_COLOR, title: costBasisLabel(costBasis) });
    }
    if (settings.extendedLine.visible) {
      const dailyClose = interval === "1d" && aligned ? (displayCandles[displayCandles.length - 1]?.close ?? null) : null;
      const extended = extendedHoursLine({
        interval,
        phase: listPhase,
        extendedPrice: extendedPrices.get(symbol) ?? null,
        regularClose: regularCloseForChart(interval, closes.get(symbol) ?? null, dailyClose),
        extendedHours,
      });
      if (extended) lines.push({ price: extended.price, color: extended.color, title: extended.title });
    }
    return lines;
  }, [
    aligned,
    closes,
    costBasis,
    displayCandles,
    extendedHours,
    extendedPrices,
    interval,
    listPhase,
    settings.costBasis.visible,
    settings.extendedLine.visible,
    symbol,
  ]);
  const expiryUntil = book && settings.book.visible ? (book.expiries[book.expiries.length - 1] ?? null) : null;
  const model = useMemo(
    () => buildChartModel(displayCandles, interval, settings, aligned ? expiryUntil : null, interval === "1d" ? null : dailyCandles),
    [displayCandles, interval, settings, expiryUntil, aligned, dailyCandles],
  );
  const chartPatterns = useMemo(() => {
    if (!settings.patterns.visible) return [];
    const spyBars = interval === "1wk" ? aggregateCandles(spyCandles, "1wk") : spyCandles;
    const marketAtrPct = spyBars.length >= 15 ? atr14PctFromCandles(spyBars) : undefined;
    if (displayCandles.length > 0) {
      return detectChartPatternCandidates(displayCandles, interval, {
        ...(marketAtrPct && marketAtrPct > 0 ? { marketAtrPct } : {}),
        dailyCandles: interval === "1wk" ? (dailyCandles ?? undefined) : undefined,
      });
    }
    return cachedPatterns ?? [];
  }, [cachedPatterns, dailyCandles, displayCandles, interval, settings.patterns.visible, spyCandles]);
  const visibleChartPatterns = useMemo(
    () => steppableChartPatterns(chartPatterns, muteState),
    [chartPatterns, muteState],
  );
  const activePatternIndex = clampPatternIndex(patternIndex, visibleChartPatterns.length);
  const activeChartPatternRow = activeChartPattern(visibleChartPatterns, activePatternIndex);
  const paintedChartPatterns = useMemo(
    () => (activeChartPatternRow ? [activeChartPatternRow] : []),
    [activeChartPatternRow],
  );
  useEffect(() => {
    setPatternIndex(0);
  }, [symbol, interval]);
  useEffect(() => {
    setPatternIndex((current) => clampPatternIndex(current, visibleChartPatterns.length));
  }, [visibleChartPatterns.length]);
  const liveBookAlerts = useMemo(() => visibleMutedAlerts(bookAlerts, muteState), [bookAlerts, muteState]);
  const mutedBookAlerts = useMemo(
    () => bookAlerts.filter((alert) => !liveBookAlerts.some((live) => live.patternId === alert.patternId)),
    [bookAlerts, liveBookAlerts],
  );
  const expiryGuides = useMemo(() => {
    if (!settings.book.visible || !book) return [];
    const seen = new Set<string>();
    const guides: ExpiryGuide[] = [];
    for (const expiry of book.expiries) {
      const guide = expiryGuide(model.times, interval, expiry);
      if (!guide || seen.has(String(guide.time))) continue;
      seen.add(String(guide.time));
      guides.push(guide);
    }
    return guides;
  }, [book, interval, model.times, settings.book.visible]);
  const legend = model.valuesAt(hover);
  const headerBar = legend.bar ?? model.valuesAt(null).bar;
  const headerChange = headerBar ? model.valuesAt(hover != null && legend.bar ? hover : null) : legend;
  const badge = sessionBadge(meta);

  const sessionBars = useMemo(() => {
    const source = isIntradayInterval(interval) ? candles : (intraday ?? []);
    return latestSessionBars(source.filter((bar): bar is ChartCandle & { time: number } => typeof bar.time === "number"));
  }, [candles, intraday, interval]);
  const profileBars = useMemo(() => {
    if (!aligned) return [];
    if (!visibleRange) return displayCandles.slice(Math.max(0, displayCandles.length - 180));
    return visibleCandleSlice(displayCandles, visibleRange.from, visibleRange.to);
  }, [aligned, displayCandles, visibleRange]);
  useEffect(() => {
    priceSpanRef.current = visiblePriceSpan(profileBars);
  }, [profileBars]);
  const profile = useMemo(() => {
    if (!settings.profile.visible || profileBars.length === 0) return null;
    return volumeProfile(profileBars, visibleProfileBinCount(visibleRange?.height || 640));
  }, [profileBars, settings.profile.visible, visibleRange?.height]);
  const homilyFlags = useMemo(() => (chartMode === "homily" ? homilyDrawn(settings) : homilyDrawn({ ...settings, homily: { ...settings.homily, visible: false } })), [settings, chartMode]);
  const surgeOn = chartMode === "marketsurge";
  const dailyForStats = interval === "1d" ? displayCandles : (dailyCandles ?? displayCandles);
  const surgeStats = useMemo(() => {
    if (!surgeOn) return null;
    return {
      atrPct: atr21Percent(dailyForStats),
      offHighPct: pctOff52wHigh(dailyForStats),
      volVsAvgPct: volVs50dAvgPct(dailyForStats),
    };
  }, [surgeOn, dailyForStats]);
  const showRs = surgeOn && marketSurge.rs && shouldShowRelativeStrength(symbol, spyCandles);
  const rsSeries = useMemo(() => (showRs ? relativeStrengthSeries(displayCandles, spyCandles) : []), [showRs, displayCandles, spyCandles]);
  const rsBadges = useMemo(() => (showRs ? rsReturnBadges(dailyForStats, spyCandles) : []), [showRs, dailyForStats, spyCandles]);
  const swingLabels = useMemo(
    () => (surgeOn && marketSurge.swings ? nonOverlappingPivots(swingPivots(displayCandles)) : []),
    [surgeOn, marketSurge.swings, displayCandles],
  );
  const pivotZone = useMemo(() => (surgeOn && marketSurge.pivot ? activePivot(displayCandles) : null), [surgeOn, marketSurge.pivot, displayCandles]);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [clock]);
  const upcomingEarnings = nextEarningsDate(earningsDates, todayIso);
  const epsDueDays = upcomingEarnings ? daysUntil(upcomingEarnings, todayIso) : null;
  const earningsTimes = useMemo(() => {
    if (!surgeOn || !marketSurge.earnings || earningsDates.length === 0) return [];
    return earningsMarkerTimes(
      displayCandles.map((bar) => bar.time),
      earningsDates,
    );
  }, [surgeOn, marketSurge.earnings, earningsDates, displayCandles]);
  const surgeVolume = useMemo(() => {
    if (!surgeOn || !marketSurge.volume) return null;
    const flags = marketSurgeVolumeFlags(displayCandles);
    return displayCandles.map((bar, i) => ({
      time: bar.time,
      value: bar.volume,
      color: flags[i] ? "#3B82F6" : "#F472B6",
      up: Boolean(flags[i]),
    }));
  }, [surgeOn, marketSurge.volume, displayCandles]);
  const surgeVolumeAvg = useMemo(() => {
    if (!surgeOn || !marketSurge.volume) return [];
    const avg = volumeSma50(displayCandles);
    return displayCandles.flatMap((bar, i) => (avg[i] == null ? [] : [{ time: bar.time, value: avg[i]! }]));
  }, [surgeOn, marketSurge.volume, displayCandles]);
  const marketSurgePaint = useMemo(() => {
    if (!surgeOn) return null;
    return {
      rs: rsSeries,
      swings: swingLabels,
      zone: pivotZone,
      showPivot: marketSurge.pivot,
      earnings: earningsTimes,
      volumeAvg: surgeVolumeAvg,
      volumeBars: surgeVolume,
      showVolume: marketSurge.volume,
    };
  }, [surgeOn, rsSeries, swingLabels, pivotZone, marketSurge.pivot, marketSurge.volume, earningsTimes, surgeVolumeAvg, surgeVolume]);
  const homily = useMemo(
    () =>
      computeHomilySuite(
        displayCandles,
        {
          macd: homilyFlags.macd,
          rsi: homilyFlags.rsi,
          mcdx: homilyFlags.mcdx,
          te: homilyFlags.te,
          bbe: homilyFlags.bbe,
          gcand: homilyFlags.gcand,
          cyq: homilyFlags.cyq,
          hvn: homilyFlags.hvn,
          squeeze: homilyFlags.squeeze,
          mcdxMode: homilyFlags.mcdxMode,
        },
        floatShares,
      ),
    [displayCandles, homilyFlags, floatShares],
  );
  const homilyPaneKinds = useMemo(() => {
    const panes: Array<"te" | "mcdx" | "macd" | "rsi"> = [];
    if (homilyFlags.te) panes.push("te");
    if (homilyFlags.mcdx) panes.push("mcdx");
    if (homilyFlags.macd) panes.push("macd");
    if (homilyFlags.rsi) panes.push("rsi");
    return panes;
  }, [homilyFlags]);
  const sessionVwapValue = useMemo(() => {
    if (!sessionBars.length) return null;
    const series = sessionVwap(
      sessionBars.map((bar) => ({
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        session: regularSessionKey(bar.time),
      })),
    );
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i] != null) return series[i]!;
    }
    return null;
  }, [sessionBars]);

  const updateDocument = useCallback((next: DrawingDocument) => {
    setDocument(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void fetch("/api/charts/drawings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol, document: next }),
      });
    }, 400);
  }, [symbol]);

  const onSelect = useCallback((id: string | null) => setSelectedId(id), []);
  const changeSettings = useCallback((next: IndicatorSettings) => {
    prefsTouched.current = true;
    setSettings(next);
  }, []);

  const changeModeView = useCallback((next: ChartMode) => {
    prefsTouched.current = true;
    setChartMode(next);
    setSettings((current) => applyChartMode(current, next));
  }, []);

  const changeMarketSurge = useCallback((next: MarketSurgeSettings) => {
    prefsTouched.current = true;
    setMarketSurge(next);
  }, []);

  const showHud = useCallback((label: string) => {
    setHud(label);
    if (hudTimer.current) clearTimeout(hudTimer.current);
    hudTimer.current = setTimeout(() => {
      hudTimer.current = null;
      setHud(null);
    }, 1400);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      const htmlTarget = target instanceof HTMLElement ? target : null;
      const current = documentRef.current;
      const shortcut = chartShortcutAction({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        target: htmlTarget
          ? {
              tagName: htmlTarget.tagName,
              isContentEditable: htmlTarget.isContentEditable,
            }
          : null,
        textSelection: window.getSelection()?.toString() ?? "",
        selectedDrawingId: selectedIdRef.current,
        clipboardReady: clipboardRef.current != null,
        drawingsLocked: current.locked,
      });
      if (shortcut?.kind === "cycle-mode") {
        event.preventDefault();
        const next = cycleChartMode(chartModeRef.current, shortcut.direction);
        changeModeView(next);
        showHud(chartModeCycleLabel(next));
        return;
      }
      if (shortcut?.kind === "cycle-overlay") {
        event.preventDefault();
        const next = cycleChartOverlayView(settingsRef.current, 1);
        changeSettings(next.settings);
        showHud(CHART_OVERLAY_LABEL[next.view]);
        return;
      }
      if (shortcut?.kind === "copy-drawing") {
        const drawing = current.drawings.find((item) => item.id === selectedIdRef.current);
        if (!drawing) return;
        event.preventDefault();
        clipboardRef.current = storeDrawingClipboard(drawing);
        showHud("Copied line");
        return;
      }
      if (shortcut?.kind === "paste-drawing") {
        const clipboard = clipboardRef.current;
        if (!clipboard || current.locked) return;
        event.preventDefault();
        const pasted = pasteDrawingFromClipboard(clipboard, priceSpanRef.current, crypto.randomUUID());
        clipboardRef.current = pasted.clipboard;
        updateDocument({ ...current, drawings: current.drawings.concat(pasted.drawing) });
        setSelectedId(pasted.drawing.id);
        showHud("Pasted line");
        return;
      }
      if (htmlTarget) {
        const tag = htmlTarget.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || htmlTarget.isContentEditable) return;
        if ((event.key === "ArrowUp" || event.key === "ArrowDown") && htmlTarget.closest("[data-ma-settings]")) return;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const next = stepTicker(navRef.current.symbols, navRef.current.symbol, event.key === "ArrowDown" ? 1 : -1);
        if (next) routerRef.current.push(`/charts/${encodeURIComponent(next)}`);
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        setTool("crosshair");
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId && !current.locked) {
        event.preventDefault();
        updateDocument({ ...current, drawings: current.drawings.filter((drawing) => drawing.id !== selectedId) });
        setSelectedId(null);
        return;
      }
      if (event.altKey && !event.metaKey && !event.ctrlKey) {
        const shortcuts: Record<string, string> = {
          t: "trend",
          r: "ray",
          h: "hline",
          p: "channel",
          f: "fib",
          x: "text",
          m: "measure",
          g: "magnet",
          l: "lock",
          v: "hide",
          "4": "60m",
          "5": "15m",
          "6": "5m",
        };
        const hit = shortcuts[event.key.toLowerCase()];
        if (!hit) return;
        event.preventDefault();
        if (hit === "magnet") setMagnet((value) => !value);
        else if (hit === "lock") updateDocument({ ...documentRef.current, locked: !documentRef.current.locked });
        else if (hit === "hide") updateDocument({ ...documentRef.current, hidden: !documentRef.current.hidden });
        else if (hit === "60m" || hit === "15m" || hit === "5m") setInterval(hit);
        else setTool(hit as ChartTool);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "d" || event.key === "D") setInterval("1d");
      if (event.key === "w" || event.key === "W") setInterval("1wk");
      if (event.key === "m" || event.key === "M") setInterval("1mo");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, updateDocument, changeModeView, changeSettings, showHud]);

  function onPen(patch: Partial<DrawStyle>) {
    if (selectedId) {
      if (document.locked) return;
      updateDocument({
        ...document,
        drawings: document.drawings.map((drawing) => (drawing.id === selectedId ? { ...drawing, ...patch } : drawing)),
      });
      return;
    }
    setPen((prev) => ({ ...prev, ...patch }));
  }

  const activePen = selectedId ? (document.drawings.find((drawing) => drawing.id === selectedId) ?? pen) : pen;
  const stageVisible = useMemo(() => {
    const drawn = indicatorVisibility(settings);
    return { ...drawn, vwap: drawn.vwap && isIntradayInterval(interval) };
  }, [settings, interval]);
  const stageColors = useMemo(
    () => ({
      ma: settings.ma.map((row) => row.color),
      maWidth: settings.ma.map((row) => row.width),
      conversion: settings.ichimoku.conversionColor,
      conversionWidth: settings.ichimoku.conversionWidth,
      base: settings.ichimoku.baseColor,
      baseWidth: settings.ichimoku.baseWidth,
      spanA: settings.ichimoku.spanAColor,
      spanAWidth: settings.ichimoku.spanAWidth,
      spanB: settings.ichimoku.spanBColor,
      spanBWidth: settings.ichimoku.spanBWidth,
      lagging: settings.ichimoku.laggingColor,
      laggingWidth: settings.ichimoku.laggingWidth,
      bbMid: settings.bb.color,
      bbMidWidth: settings.bb.midWidth,
      bbUp: settings.bb.upColor,
      bbUpWidth: settings.bb.upWidth,
      bbLo: settings.bb.loColor,
      bbLoWidth: settings.bb.loWidth,
      bmsbSma: settings.bmsb.smaColor,
      bmsbSmaWidth: settings.bmsb.smaWidth,
      bmsbEma: settings.bmsb.emaColor,
      bmsbEmaWidth: settings.bmsb.emaWidth,
      vwap: settings.vwap.color,
      vwapWidth: settings.vwap.width,
    }),
    [settings],
  );
  const changeUp = headerChange.change != null ? headerChange.change > 0 : null;
  const vwapNote = !isIntradayInterval(interval)
    ? intradayError
      ? "No intraday"
      : sessionVwapValue != null
        ? formatPx(sessionVwapValue)
        : "Intraday only"
    : null;

  return (
    <div data-chart-workspace className="flex min-h-0 flex-1 flex-col bg-[#0a0a0a] text-zinc-100" style={{ colorScheme: "dark" }}>
      <header className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-3 py-2">
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const next = query.trim().toUpperCase();
            if (next) router.push(`/charts/${encodeURIComponent(next)}`);
          }}
        >
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Ticker"
            placeholder="Ticker"
            className="h-9 w-28 rounded border border-zinc-400 bg-zinc-900 px-2 text-sm font-semibold tracking-wide text-zinc-100"
            style={{ colorScheme: "dark" }}
          />
        </form>
        <div className="flex gap-1">
          {INTERVALS.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.title}
              aria-pressed={interval === item.id}
              onClick={() => setInterval(item.id)}
              className={
                "h-8 rounded border px-2 text-xs font-semibold " +
                (interval === item.id ? "border-zinc-200 bg-zinc-800 text-zinc-100" : "border-zinc-400 bg-zinc-900 text-zinc-100")
              }
            >
              {item.label}
            </button>
          ))}
          <ChartModeSwitcher mode={chartMode} onMode={changeModeView} onHelp={help.toggleFrom} />
          <button
            type="button"
            aria-label="Extended hours"
            aria-pressed={intradayChart ? extendedHours : undefined}
            disabled={!intradayChart}
            title={
              intradayChart
                ? "Premarket 4:00–9:30 AM ET and after-hours 4:00–8:00 PM ET"
                : "Extended hours apply to 5-minute, 15-minute, and 1-hour charts"
            }
            onClick={() => setExtendedHours((value) => !value)}
            className={
              "h-8 rounded border px-2 text-xs font-semibold " +
              (!intradayChart
                ? "cursor-not-allowed border-zinc-500 bg-zinc-950 text-zinc-300"
                : extendedHours
                  ? "border-zinc-200 bg-zinc-800 text-zinc-100"
                  : "border-zinc-400 bg-zinc-900 text-zinc-100")
            }
          >
            Ext
          </button>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-sm font-semibold text-zinc-100">{meta?.name ?? symbol}</span>
            <span className="text-xs text-zinc-300">
              {symbol} {intervalLabel(interval)} {meta?.exchange ?? ""}
            </span>
            {badge ? (
              <span className="rounded bg-amber-300 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-950">
                {badge.label} {formatPx(badge.quote.price)}
              </span>
            ) : null}
            {fromCache ? <span className="text-[10px] text-zinc-300">Cached</span> : null}
          </div>
          {headerBar ? (
            <div className="mt-0.5 flex flex-wrap gap-3 font-mono text-xs text-zinc-100">
              <span>O {formatPx(headerBar.open)}</span>
              <span>H {formatPx(headerBar.high)}</span>
              <span>L {formatPx(headerBar.low)}</span>
              <span>C {formatPx(headerBar.close)}</span>
              <span className={changeUp == null ? "text-zinc-300" : changeUp ? "text-[#089981]" : "text-[#F23645]"}>
                {formatChange(headerChange.change, headerChange.changePct)}
              </span>
            </div>
          ) : (
            <div className="text-xs text-zinc-300">{loading ? "Loading candles…" : (error ?? "No bars")}</div>
          )}
        </div>
      </header>
      {surgeOn && marketSurge.stats && surgeStats ? (
        <MarketSurgeStats
          atrPct={surgeStats.atrPct}
          offHighPct={surgeStats.offHighPct}
          volVsAvgPct={surgeStats.volVsAvgPct}
          badges={rsBadges}
          showRs={Boolean(showRs)}
          epsDueDays={marketSurge.earnings ? epsDueDays : null}
          onHelp={help.toggleFrom}
        />
      ) : null}
      {surgeOn ? <MarketSurgeSettingsBar settings={marketSurge} onChange={changeMarketSurge} onHelp={help.toggleFrom} /> : null}
      <ChartHelpPopup
        anchor={help.anchor}
        onClose={help.closeNow}
        onHoverKeep={help.keepHover}
        onHoverLeave={help.leaveHover}
      />
      {(() => {
        const scoped = patternAlertsForSymbol(liveBookAlerts, symbol).filter((alert) =>
          bookAlertCardVisibleForView(alert, viewChartHide, { symbol, interval }),
        );
        const alert = scoped[0];
        if (!alert) return null;
        return (
          <PatternBookAlertCard
            alert={alert}
            remaining={scoped.length}
            onViewChart={() => {
              setViewChartHide(hideBookAlertCardForView(alert));
              router.push(`/charts/${encodeURIComponent(alert.symbol)}?interval=${encodeURIComponent(alert.interval)}&patterns=1`);
            }}
            onDismissToday={() => {
              void fetch("/api/charts/patterns/alerts", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ patternId: alert.patternId, action: "dismiss-today" }),
              }).then(() => setBookAlerts((current) => current.filter((item) => item.patternId !== alert.patternId)));
            }}
            onConfirmClose={() => {
              void fetch("/api/charts/patterns/alerts", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ patternId: alert.patternId, action: "confirm-close" }),
              }).then(() => setBookAlerts((current) => current.filter((item) => item.patternId !== alert.patternId)));
            }}
          />
        );
      })()}
      {!symbol ? (
        <SearchLanding recent={recent} onPick={(next) => router.push(`/charts/${encodeURIComponent(next)}`)} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ChartToolbar
            tool={tool}
            onTool={setTool}
            magnet={magnet}
            onMagnet={setMagnet}
            locked={document.locked}
            onLocked={(locked) => updateDocument({ ...document, locked })}
            hidden={document.hidden}
            onHidden={(hidden) => updateDocument({ ...document, hidden })}
            onDelete={() => {
              if (selectedId && !document.locked) {
                updateDocument({ ...document, drawings: document.drawings.filter((drawing) => drawing.id !== selectedId) });
                setSelectedId(null);
                return;
              }
              setTool("delete");
            }}
            pen={{ color: activePen.color, width: activePen.width, dash: activePen.dash }}
            onPen={onPen}
            trendExtend={trendExtend}
            onExtend={(extend) => {
              setTrendExtend(extend);
              if (document.locked) return;
              const selected = document.drawings.find((drawing) => drawing.id === selectedId);
              if (selected?.type !== "trend") return;
              updateDocument({
                ...document,
                drawings: document.drawings.map((drawing) => (drawing.id === selectedId && drawing.type === "trend" ? { ...drawing, extend } : drawing)),
              });
            }}
          />
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 min-w-0 flex-1">
              {aligned && candles.length > 0 ? (
                <ChartStage
                  key={`${symbol}-${interval}-${intradayChart && extendedHours ? "ext" : "rth"}-${homilyPaneKinds.length > 0 ? "homily" : "plain"}`}
                  ticker={symbol}
                  model={model}
                  interval={interval}
                  tool={tool}
                  magnet={magnet}
                  locked={document.locked}
                  drawingsHidden={document.hidden}
                  drawings={document.drawings}
                  pen={{ color: activePen.color, width: activePen.width, dash: activePen.dash }}
                  trendExtend={trendExtend}
                  onFinished={() => setTool("crosshair")}
                  book={book}
                  bookVisible={settings.book.visible}
                  expiryGuides={expiryGuides}
                  guides={guides}
                  profile={profile}
                  profileVisible={settings.profile.visible && profile != null && profile.length > 0}
                  profileUp={settings.profile.up || CANDLE_UP}
                  profileDown={settings.profile.down || CANDLE_DOWN}
                  profileOpacity={settings.profile.opacity}
                  settingsVisible={stageVisible}
                  colors={stageColors}
                  onHover={setHover}
                  onSelect={onSelect}
                  selectedId={selectedId}
                  onDrawingsChange={(drawings) => updateDocument({ ...document, drawings })}
                  onVisibleRange={setVisibleRange}
                  sessionShades={sessionShades}
                  logScale={logScale}
                  onToggleLog={() => setLogScale((value) => !value)}
                  homilyRibbon={homilyFlags.bbe ? homily.ribbon : null}
                  homilyGcand={homilyFlags.gcand ? homily.gcand : null}
                  homilyHvn={homilyFlags.hvn ? homily.hvn : []}
                  homilyCyq={homilyFlags.cyq ? homily.cyq : null}
                  homilySqueeze={homilyFlags.squeeze ? homily.squeeze : []}
                  patterns={paintedChartPatterns}
                  patternsVisible={settings.patterns.visible}
                  patternIndex={activePatternIndex}
                  patternCount={visibleChartPatterns.length}
                  patternMuted={activeChartPatternRow ? patternIsMuted(activeChartPatternRow, muteState) : false}
                  showCallouts={!calloutPrefs.hidden}
                  onPatternStep={(delta) => setPatternIndex(stepPatternIndex(activePatternIndex, visibleChartPatterns.length, delta))}
                  onTogglePatternMute={() => {
                    if (!activeChartPatternRow) return;
                    const nextMute = togglePatternDetectionMute(muteState, activeChartPatternRow);
                    commitPatternMuteState(nextMute);
                    const nextList = steppableChartPatterns(chartPatterns, nextMute);
                    setPatternIndex(indexAfterPatternMute(visibleChartPatterns, nextList, activePatternIndex, nextMute));
                  }}
                  onToggleCallouts={() => commitPatternCalloutPrefs({ hidden: !calloutPrefs.hidden })}
                  marketSurge={marketSurgePaint}
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-zinc-300">{loading ? "Loading candles…" : (error ?? "No candles")}</div>
              )}
              {hud ? (
                <div
                  data-chart-hud
                  className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-zinc-400 bg-zinc-900/95 px-3 py-1 text-[11px] font-semibold tracking-wide text-zinc-50 shadow"
                >
                  {hud}
                </div>
              ) : null}
              <ChartLegend
                settings={settings}
                values={legend.bar ? legend : model.valuesAt(null)}
                vwapNote={settings.vwap.visible ? vwapNote : null}
                profileBins={profile?.length ?? null}
                openGear={gear}
                onGear={setGear}
                onChange={changeSettings}
                showHomily={chartMode === "homily"}
                collapsed={legendCollapsed}
                onCollapsed={setLegendCollapsed}
              />
              {chartMode === "homily" && homilyFlags.squeeze ? (
                <div
                  className="pointer-events-auto absolute right-2 top-2 z-20 flex items-center gap-1.5 rounded-md border border-zinc-500 bg-[#131722]/95 px-2 py-1 text-[10px] text-zinc-100"
                  data-homily-primary-signal
                >
                  <span>Volatility Hole</span>
                  <span className="rounded border border-zinc-400 bg-zinc-900 px-1 leading-4 text-zinc-50">#1 Primary Signal</span>
                  <ChartHelpButton id="squeeze" label="Volatility Hole" onToggle={help.toggleFrom} />
                </div>
              ) : null}
            </div>
            {aligned && candles.length > 0 && homilyPaneKinds.length > 0 ? (
              <HomilyPanes
                candles={displayCandles}
                suite={homily}
                panes={homilyPaneKinds}
                visibleRange={visibleRange}
                hover={hover}
                mcdxMode={homilyFlags.mcdxMode}
                onHelp={help.toggleFrom}
              />
            ) : null}
          </div>
          <ChartSidePanel
            active={symbol}
            book={bookRows}
            watchlist={watchRows}
            mode={changeMode}
            alerts={liveBookAlerts}
            mutedAlerts={mutedBookAlerts}
            showMuted={muteState.showMuted}
            onToggleShowMuted={() => commitPatternMuteState({ ...muteState, showMuted: !muteState.showMuted })}
            onOpenMutePopup={() => setMuteOpen(true)}
            onToggleMode={() => setChangeMode((current) => (current === "percent" ? "dollars" : "percent"))}
            onPick={(next) => router.push(`/charts/${encodeURIComponent(next)}`)}
            onPickAlert={(alert) =>
              router.push(`/charts/${encodeURIComponent(alert.symbol)}?interval=${encodeURIComponent(alert.interval)}&patterns=1`)
            }
            onAdd={(next) => {
              void fetch("/api/charts/watchlist", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ symbol: next }),
              })
                .then((response) => response.json() as Promise<{ ok?: boolean; symbols?: string[] }>)
                .then((body) => {
                  if (body.ok) setWatchlist(body.symbols ?? []);
                })
                .catch(() => null);
            }}
            onRemove={(next) => {
              void fetch(`/api/charts/watchlist?symbol=${encodeURIComponent(next)}`, { method: "DELETE" })
                .then((response) => response.json() as Promise<{ ok?: boolean; symbols?: string[] }>)
                .then((body) => {
                  if (body.ok) setWatchlist(body.symbols ?? []);
                })
                .catch(() => null);
            }}
          />
        </div>
      )}
      <PatternMutePopup
        open={muteOpen}
        state={muteState}
        detected={chartPatterns}
        onChange={commitPatternMuteState}
        onClose={() => setMuteOpen(false)}
      />
    </div>
  );
}

function intervalLabel(interval: ChartInterval): string {
  if (interval === "1d") return "1D";
  if (interval === "1wk") return "1W";
  if (interval === "1mo") return "1M";
  if (interval === "60m") return "1H";
  return interval;
}

function SearchLanding({ recent, onPick }: { recent: string[]; onPick: (symbol: string) => void }) {
  return (
    <div className="flex flex-1 flex-col gap-4 px-6 py-8">
      <h1 className="text-lg font-semibold text-zinc-100">Charts</h1>
      <p className="max-w-xl text-sm text-zinc-300">Search a ticker. Daily candles, the moving-average ribbon, and Ichimoku load first. Drawings stay on this machine.</p>
      {recent.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {recent.map((item) => (
            <button key={item} type="button" onClick={() => onPick(item)} className="h-8 rounded border border-zinc-400 bg-zinc-900 px-3 text-sm text-zinc-100">
              {item}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
