import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatPx } from "@/lib/charts/format";
import { changeTone, CHANGE_TONE_COLOR, dayChange, formatListChange, sortBookBySize } from "@/lib/charts/symbolList";
import { DEFAULT_INDICATORS, maLineLabel } from "@/lib/charts/indicatorSettings";
import type { ChartCandle } from "@/lib/charts/types";
import { drawingsForSymbol } from "@/lib/phoneCharts/drawings";
import { resolvePhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import {
  readPhoneDesktopLines,
  readPhoneInterval,
  readPhoneList,
  readPhonePatterns,
  readPhoneSma,
  readPhoneScreen,
  readPhoneStrikes,
  readPhoneSymbol,
  readPhoneVolume,
  writePhoneDesktopLines,
  writePhonePatterns,
  writePhoneStrikes,
  writePhoneVolume,
  writePhoneInterval,
  writePhoneList,
  writePhoneScreen,
  writePhoneSma,
  writePhoneSymbol,
} from "@/lib/phoneCharts/prefs";
import {
  type PhoneDrawingBook,
  type PhoneIchimoku,
  type PhoneInterval,
  type PhoneMaRibbon,
  type PhonePatternAlert,
  type PhonePerformance,
  type PhoneSnapshot,
} from "@/lib/phoneCharts/protocol";
import { PatternAlertCard } from "./PatternAlertCard";
import {
  emptyPatternMuteState,
  mutedPatternKindOptions,
  readPatternMuteState,
  toggleMutedKind,
  visibleMutedAlerts,
  writePatternMuteState,
  type PatternMuteState,
} from "@/lib/charts/patternMute";
import { type PatternKind } from "@/lib/charts/patterns";
import {
  closePhonePatternAlert,
  dismissPhonePatternAlertToday,
  phoneAlertFlashBySymbol,
  phoneAlertsForSymbol,
  visiblePhonePatternAlerts,
} from "./patternAlerts";
import { phoneReadout } from "@/lib/phoneCharts/readout";
import { snapshotNeedsSync } from "@/lib/phoneCharts/syncRequest";

import { BriefScreen } from "./BriefScreen";
import { hybridPhoneList } from "./hybridList";
import { edgeSwipeCommits, edgeSwipeStarts, stepHybridSymbol } from "./phoneGestures";
import { ScrubPill } from "./ScrubPill";
import {
  RELOAD_GUARD_KEY,
  buildReloadNeeded,
  foregroundRefreshDue,
  loadedMainAsset,
  mainAssetFromHtml,
  shouldReloadForBuild,
} from "./resumeRefresh";
import { ChartPane } from "./ChartPane";
import {
  nextPhoneCloudMode,
  phoneCloudModeLabel,
  phoneCloudModeOn,
  phoneCloudModeStored,
  readPhoneCloudMode,
  writePhoneCloudMode,
  type PhoneCloudMode,
} from "./cloudMode";
import {
  PHONE_PICKER_INTERVALS,
  nextPhonePicker,
  phoneIntervalLabel,
  pickerBubbleLabel,
  pickerClosesOnKey,
  type PhonePickerId,
} from "./picker";
import { Tap } from "./Tap";
import { phoneViewOn, phoneViewOptions, type PhoneViewOption } from "./views";

type ListTab = "book" | "watchlist";
type ChartLoad = { source: string; asOf: string | null; bars: ChartCandle[] };
type SnapshotBody = {
  snapshot?: PhoneSnapshot | null;
  drawings?: PhoneDrawingBook;
  ma?: PhoneMaRibbon | null;
  ichimoku?: PhoneIchimoku | null;
  performance?: PhonePerformance | null;
  alerts?: PhonePatternAlert[] | null;
};
type PhoneScreen = "chart" | "brief";

const INTERVALS = PHONE_PICKER_INTERVALS;

function browserStorage(): { getItem(key: string): string | null; setItem(key: string, value: string): void } {
  try {
    const box = window.localStorage;
    box.getItem("fh.phone.interval.v1");
    return box;
  } catch {
    const map = new Map<string, string>();
    return {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
    };
  }
}

function formatAsOf(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function App() {
  const storage = useMemo(() => browserStorage(), []);
  const [snapshot, setSnapshot] = useState<PhoneSnapshot | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<ListTab>(() => readPhoneList(storage));
  const [symbol, setSymbol] = useState<string | null>(() => readPhoneSymbol(storage));
  const [interval, setInterval] = useState<PhoneInterval>(() => readPhoneInterval(storage));
  const [smaOn, setSmaOn] = useState<boolean[]>(() => readPhoneSma(storage));
  const [desktopBook, setDesktopBook] = useState<PhoneDrawingBook>({});
  const [ma, setMa] = useState<PhoneMaRibbon | null>(null);
  const [ichimoku, setIchimoku] = useState<PhoneIchimoku | null>(null);
  const [performance, setPerformance] = useState<PhonePerformance | null>(null);
  const [patternAlerts, setPatternAlerts] = useState<PhonePatternAlert[]>([]);
  const [alertTick, setAlertTick] = useState(0);
  const [muteState, setMuteState] = useState<PatternMuteState>(() =>
    typeof window === "undefined" ? emptyPatternMuteState() : readPatternMuteState(storage),
  );
  const [muteOpen, setMuteOpen] = useState(false);
  const [screen, setScreen] = useState<PhoneScreen>(() => readPhoneScreen(storage));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cloudMode, setCloudMode] = useState<PhoneCloudMode>(() =>
    readPhoneCloudMode(storage, DEFAULT_INDICATORS.ichimoku.visible),
  );
  const [picker, setPicker] = useState<PhonePickerId>(null);
  const [showDesktop, setShowDesktop] = useState(() => readPhoneDesktopLines(storage));
  const [volOn, setVolOn] = useState(() => readPhoneVolume(storage));
  const [strikesOn, setStrikesOn] = useState(() => readPhoneStrikes(storage));
  const [patternsOn, setPatternsOn] = useState(() => readPhonePatterns(storage));
  const [chart, setChart] = useState<ChartLoad | null>(null);
  const [dailyBars, setDailyBars] = useState<ChartCandle[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [liveGen, setLiveGen] = useState(0);
  const refreshGen = useRef(0);
  const lastForegroundAt = useRef(0);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const edgeSwipe = useRef<{ x: number; y: number } | null>(null);
  const candleKey = useRef("");

  useEffect(() => {
    let dead = false;
    fetch("/api/snapshot", { cache: "no-store" })
      .then((response) => response.json() as Promise<SnapshotBody>)
      .then((body) => {
        if (dead) return;
        setSnapshot(body.snapshot ?? null);
        setDesktopBook(body.drawings ?? {});
        setMa(body.ma ?? null);
        setIchimoku(body.ichimoku ?? null);
        setPerformance(body.performance ?? null);
        setPatternAlerts(body.alerts ?? []);
      })
      .catch(() => {
        if (!dead) setSnapshot(null);
      })
      .finally(() => {
        if (!dead) setReady(true);
      });
    return () => {
      dead = true;
    };
  }, []);

  const book = useMemo(() => sortBookBySize(snapshot?.book ?? []), [snapshot]);
  const unmutedAlerts = useMemo(
    () => visiblePhonePatternAlerts(patternAlerts, storage),
    [patternAlerts, storage, alertTick],
  );
  const liveAlerts = useMemo(() => visibleMutedAlerts(unmutedAlerts, muteState), [unmutedAlerts, muteState]);
  const mutedAlerts = useMemo(
    () => unmutedAlerts.filter((alert) => !liveAlerts.some((live) => live.patternId === alert.patternId)),
    [unmutedAlerts, liveAlerts],
  );
  const [viewChartHide, setViewChartHide] = useState<{ patternId: string; symbol: string; interval: string } | null>(null);
  const chartAlerts = useMemo(
    () =>
      phoneAlertsForSymbol(liveAlerts, symbol).filter(
        (alert) =>
          !(
            viewChartHide &&
            viewChartHide.patternId === alert.patternId &&
            viewChartHide.symbol === (symbol ?? "").toUpperCase() &&
            viewChartHide.interval === interval
          ),
      ),
    [liveAlerts, symbol, interval, viewChartHide],
  );
  const alertFlash = useMemo(() => phoneAlertFlashBySymbol(liveAlerts), [liveAlerts]);
  const names = tab === "book" ? book.map((row) => row.symbol) : (snapshot?.watchlist ?? []);

  useEffect(() => {
    if (!snapshot) return;
    const known = new Set([...snapshot.book.map((row) => row.symbol), ...snapshot.watchlist]);
    if (symbol && known.has(symbol)) return;
    const next = book[0]?.symbol ?? snapshot.watchlist[0] ?? null;
    setSymbol(next);
    if (next) writePhoneSymbol(storage, next);
  }, [snapshot, book, symbol, storage]);

  useEffect(() => {
    if (!symbol) return;
    const key = `${symbol}:${interval}`;
    const switched = candleKey.current !== key;
    candleKey.current = key;
    let dead = false;
    if (switched) setChart(null);
    const query = new URLSearchParams({ symbol, interval });
    fetch(`/api/candles?${query.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<ChartLoad>;
      })
      .then((body) => {
        if (!dead) setChart({ source: body.source, asOf: body.asOf, bars: body.bars ?? [] });
      })
      .catch(() => {
        if (!dead) setChart({ source: "none", asOf: null, bars: [] });
      });
    return () => {
      dead = true;
    };
  }, [symbol, interval, snapshot?.asOf, liveGen]);

  useEffect(() => {
    const lines = ma?.lines.length ? ma.lines : DEFAULT_INDICATORS.ma;
    const needsDaily = lines.some((line) => line.basis === "day" || line.basis === "week");
    if (!symbol || !needsDaily || interval === "1d") {
      if (!needsDaily) setDailyBars([]);
      return;
    }
    let dead = false;
    const query = new URLSearchParams({ symbol, interval: "1d" });
    void fetch(`/api/candles?${query.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<ChartLoad>;
      })
      .then((body) => {
        if (!dead) setDailyBars(body.bars ?? []);
      })
      .catch(() => {
        if (!dead) setDailyBars([]);
      });
    return () => {
      dead = true;
    };
  }, [symbol, interval, ma, snapshot?.asOf, liveGen]);

  const askSync = useCallback(async (asOf: string | null | undefined) => {
    if (!snapshotNeedsSync(asOf, Date.now())) return;
    const gen = ++refreshGen.current;
    let accepted = false;
    try {
      const response = await fetch("/api/sync-request", { method: "POST", cache: "no-store" });
      const body = (await response.json()) as { accepted?: boolean };
      accepted = body.accepted === true;
    } catch {
      return;
    }
    if (!accepted || gen !== refreshGen.current) return;
    setRefreshing(true);
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline && gen === refreshGen.current) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      if (gen !== refreshGen.current) return;
      try {
        const response = await fetch("/api/snapshot", { cache: "no-store" });
        const body = (await response.json()) as SnapshotBody;
        const next = body.snapshot ?? null;
        if (next?.asOf && next.asOf !== asOf) {
          setSnapshot(next);
          setDesktopBook(body.drawings ?? {});
          setMa(body.ma ?? null);
          setIchimoku(body.ichimoku ?? null);
          setPerformance(body.performance ?? null);
          setPatternAlerts(body.alerts ?? []);
          setRefreshing(false);
          return;
        }
      } catch {
        // The Mac may still be syncing.
      }
    }
    if (gen === refreshGen.current) setRefreshing(false);
  }, []);

  useEffect(() => {
    if (!ready) return;
    void askSync(snapshot?.asOf);
    // Only when the app becomes ready, not on every snapshot refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, askSync]);

  const applySnapshot = useCallback((body: SnapshotBody) => {
    setSnapshot(body.snapshot ?? null);
    setDesktopBook(body.drawings ?? {});
    setMa(body.ma ?? null);
    setIchimoku(body.ichimoku ?? null);
    setPerformance(body.performance ?? null);
    setPatternAlerts(body.alerts ?? []);
  }, []);

  const refreshLiveData = useCallback(async () => {
    try {
      const response = await fetch("/api/snapshot", { cache: "no-store" });
      const body = (await response.json()) as SnapshotBody;
      applySnapshot(body);
    } catch {
      // Keep the last snapshot if the phone is offline.
    }
    setLiveGen((gen) => gen + 1);
  }, [applySnapshot]);

  const checkForNewBuild = useCallback(async () => {
    void navigator.serviceWorker?.getRegistration().then((registration) => registration?.update());
    try {
      const response = await fetch("/index.html", { cache: "no-store" });
      if (!response.ok) return false;
      const live = mainAssetFromHtml(await response.text());
      const loaded = loadedMainAsset(document);
      let guarded: string | null = null;
      try {
        guarded = sessionStorage.getItem(RELOAD_GUARD_KEY);
      } catch {
        guarded = null;
      }
      if (!shouldReloadForBuild({ loaded, live, guardedFingerprint: guarded })) {
        if (!buildReloadNeeded(loaded, live)) {
          try {
            sessionStorage.removeItem(RELOAD_GUARD_KEY);
          } catch {
            // Private mode can block sessionStorage.
          }
        }
        return false;
      }
      try {
        sessionStorage.setItem(RELOAD_GUARD_KEY, live ?? "");
      } catch {
        // Reload anyway; a blocked store only loses the loop guard.
      }
      window.location.reload();
      return true;
    } catch {
      return false;
    }
  }, []);

  const onForeground = useCallback(() => {
    void (async () => {
      const reloaded = await checkForNewBuild();
      if (reloaded) return;
      const now = Date.now();
      if (!foregroundRefreshDue(lastForegroundAt.current, now)) return;
      lastForegroundAt.current = now;
      await refreshLiveData();
      void askSync(snapshot?.asOf);
    })();
  }, [askSync, checkForNewBuild, refreshLiveData, snapshot?.asOf]);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") onForeground();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted || document.visibilityState === "visible") onForeground();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [onForeground]);

  const row = book.find((item) => item.symbol === symbol) ?? null;
  const desktopDrawings = symbol ? drawingsForSymbol(desktopBook, symbol) : [];
  const ribbon = ma && ma.lines.length > 0 ? ma.lines : DEFAULT_INDICATORS.ma;
  const ribbonOn = ma ? ma.visible : true;
  const ichimokuSettings = resolvePhoneIchimoku(ichimoku);
  const viewOptions = phoneViewOptions(
    ribbon.flatMap((setting, index) => (ribbonOn && setting.visible ? [{ index, label: maLineLabel(setting) }] : [])),
  );

  useEffect(() => {
    if (phoneCloudModeStored(storage)) return;
    setCloudMode(ichimokuSettings.visible ? "basic" : "off");
  }, [ichimokuSettings.visible, storage]);

  useEffect(() => {
    if (!picker) return;
    function onKey(event: KeyboardEvent) {
      if (pickerClosesOnKey(event.key)) setPicker(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picker]);
  // Bars are the series /api/candles returned. The quote is the readout and the guide lines only.
  const bars = chart?.bars ?? [];
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const now = new Date();
  const readout = phoneReadout({
    quote: symbol ? snapshot?.quotes?.[symbol] : null,
    now,
    seriesAsOf: chart?.asOf ?? null,
    fallback: { price: last?.close ?? null, change: dayChange(last?.close ?? null, prev?.close ?? null) },
  });
  const tone = changeTone(readout.change.percent);

  function pickSymbol(next: string, list?: ListTab, openDrawer = true) {
    setSymbol(next);
    writePhoneSymbol(storage, next);
    if (list) pickTab(list);
    setPicker(null);
    if (screen === "brief" && openDrawer) setDrawerOpen(true);
  }

  function stepTicker(step: -1 | 1) {
    const symbols = hybridPhoneList(book, snapshot?.watchlist ?? [], snapshot?.quotes).map((row) => row.symbol);
    const next = stepHybridSymbol(symbols, symbol, step);
    if (next && next !== symbol) pickSymbol(next, undefined, drawerOpen);
  }

  function pickScreen(next: PhoneScreen) {
    setScreen(next);
    writePhoneScreen(storage, next);
    setPicker(null);
    if (next === "brief") setDrawerOpen(false);
  }

  function pickInterval(next: PhoneInterval) {
    setInterval(next);
    writePhoneInterval(storage, next);
    setPicker(null);
  }

  function pickTab(next: ListTab) {
    setTab(next);
    writePhoneList(storage, next);
  }

  function cycleCloud() {
    setCloudMode((mode) => {
      const next = nextPhoneCloudMode(mode);
      writePhoneCloudMode(storage, next);
      return next;
    });
    requestAnimationFrame(() => {
      const tray = document.querySelector("[data-testid='bottom-bar']");
      const cloud = document.querySelector("[data-testid='ichimoku-cloud']");
      if (!(tray instanceof HTMLElement) || !(cloud instanceof HTMLElement)) return;
      const trayBox = tray.getBoundingClientRect();
      const cloudBox = cloud.getBoundingClientRect();
      if (cloudBox.right > trayBox.right - 4) tray.scrollLeft += cloudBox.right - trayBox.right + 6;
      if (cloudBox.left < trayBox.left + 4) tray.scrollLeft -= trayBox.left - cloudBox.left + 6;
    });
  }

  function togglePatterns() {
    setPatternsOn((on) => {
      writePhonePatterns(storage, !on);
      return !on;
    });
  }

  function toggleSma(index: number) {
    const next = Array.from({ length: ribbon.length }, (_, i) => smaOn[i] !== false);
    next[index] = !next[index];
    setSmaOn(next);
    writePhoneSma(storage, next);
  }

  function toggleDesktop() {
    setShowDesktop((on) => {
      writePhoneDesktopLines(storage, !on);
      return !on;
    });
  }

  function toggleVolume() {
    setVolOn((on) => {
      writePhoneVolume(storage, !on);
      return !on;
    });
  }

  function toggleStrikes() {
    setStrikesOn((on) => {
      writePhoneStrikes(storage, !on);
      return !on;
    });
  }

  function toggleView(id: PhoneViewOption["id"]) {
    if (id === "patterns") {
      togglePatterns();
      return;
    }
    if (id === "volume") {
      toggleVolume();
      return;
    }
    if (id === "strikes") {
      toggleStrikes();
      return;
    }
    if (id === "lines") {
      toggleDesktop();
      return;
    }
    const index = Number(id.slice(4));
    if (Number.isInteger(index) && index >= 0) toggleSma(index);
  }

  return (
    <div className="app">
      <header className="top">
        <div
          className="title-row"
          onPointerDown={(event) => {
            swipe.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerUp={(event) => {
            const start = swipe.current;
            swipe.current = null;
            if (!start || names.length < 2 || !symbol) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
            const index = Math.max(0, names.indexOf(symbol));
            const step = dx < 0 ? 1 : -1;
            const next = names[(index + step + names.length) % names.length];
            if (next && next !== symbol) pickSymbol(next);
          }}
        >
          <strong className="sym" data-testid="header-symbol">
            {symbol ?? "Ticker"}
          </strong>
          {readout.price != null ? (
            <span className="px" data-testid="header-price">
              {formatPx(readout.price)}
            </span>
          ) : null}
          {readout.change.percent != null ? (
            <span className="chg" style={{ color: CHANGE_TONE_COLOR[tone] }}>
              {formatListChange(readout.change, "percent")}
            </span>
          ) : null}
          {readout.extended ? (
            <span className="ext" title={readout.extended.phase === "premarket" ? "Premarket" : "After hours"}>
              {readout.extended.phase === "premarket" ? "☀" : "☾"} {formatPx(readout.extended.price)}{" "}
              {formatListChange({ dollars: null, percent: readout.extended.percent }, "percent")}
            </span>
          ) : null}
          {screen === "chart" ? (
            <span
              className={readout.stale ? "meta stale" : "meta"}
              data-testid="source"
              title={readout.stale ? "Chart data is more than 15 minutes old" : undefined}
            >
              {refreshing
                ? "refreshing…"
                : !ready
                  ? ""
                  : chart == null
                    ? "loading"
                    : chart.source === "none"
                      ? "no data"
                      : `${chart.source} · ${formatAsOf(chart.asOf)}`}
            </span>
          ) : (
            <span className="meta">{refreshing ? "refreshing…" : performance?.asOf ? formatAsOf(performance.asOf) : ""}</span>
          )}
          {names.length === 0 ? (
            <span className="meta">{ready ? (tab === "book" ? "No book yet" : "Watchlist is empty") : ""}</span>
          ) : null}
        </div>
      </header>
      {screen === "chart" && chartAlerts[0] ? (
        <PatternAlertCard
          alert={chartAlerts[0]}
          remaining={chartAlerts.length}
          onViewChart={() => {
            const alert = chartAlerts[0];
            if (!alert) return;
            setViewChartHide({
              patternId: alert.patternId,
              symbol: alert.symbol.trim().toUpperCase(),
              interval: alert.interval,
            });
            pickSymbol(alert.symbol, "book", false);
            pickInterval(alert.interval);
            setPatternsOn(true);
            writePhonePatterns(storage, true);
            pickScreen("chart");
            setAlertTick((tick) => tick + 1);
          }}
          onDismissToday={() => {
            const alert = chartAlerts[0];
            if (!alert) return;
            dismissPhonePatternAlertToday(storage, alert.patternId);
            setAlertTick((tick) => tick + 1);
          }}
          onConfirmClose={() => {
            const alert = chartAlerts[0];
            if (!alert) return;
            closePhonePatternAlert(storage, alert.patternId);
            setAlertTick((tick) => tick + 1);
          }}
        />
      ) : null}
      {screen === "brief" ? (
        <BriefScreen
          snapshot={snapshot}
          performance={performance}
          symbol={symbol}
          bookRow={row}
          now={now}
          drawerOpen={drawerOpen}
          refreshKey={liveGen}
          onDrawerOpen={setDrawerOpen}
          alerts={liveAlerts}
          mutedAlerts={mutedAlerts}
          showMuted={muteState.showMuted}
          alertFlash={alertFlash}
          onToggleShowMuted={() => {
            const next = { ...muteState, showMuted: !muteState.showMuted };
            writePatternMuteState(storage, next);
            setMuteState(next);
            setAlertTick((tick) => tick + 1);
          }}
          onOpenMutePopup={() => setMuteOpen(true)}
          onPickSymbol={(next) => pickSymbol(next)}
          onPickAlert={(alert) => {
            pickSymbol(alert.symbol, "book", false);
            pickInterval(alert.interval);
            setPatternsOn(true);
            writePhonePatterns(storage, true);
            pickScreen("chart");
          }}
          onOpenChart={() => pickScreen("chart")}
        />
      ) : (
      <main className="chart-wrap">
        <div
          className="edge-back"
          data-testid="chart-edge-back"
          onPointerDown={(event) => {
            if (!edgeSwipeStarts(event.clientX)) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            edgeSwipe.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerUp={(event) => {
            const start = edgeSwipe.current;
            edgeSwipe.current = null;
            if (!start) return;
            if (edgeSwipeCommits(event.clientX - start.x, event.clientY - start.y)) pickScreen("brief");
          }}
          onPointerCancel={() => {
            edgeSwipe.current = null;
          }}
        />
        {symbol && bars.length > 0 ? (
          <ChartPane
            key={`${symbol}:${interval}`}
            symbol={symbol}
            bars={bars}
            interval={interval}
            seriesKey={`${symbol}:${interval}`}
            dailyBars={interval === "1d" ? bars : dailyBars}
            smaOn={smaOn}
            lines={row?.lines ?? []}
            cost={row?.cost ?? null}
            quote={symbol ? (snapshot?.quotes?.[symbol] ?? null) : null}
            desktopDrawings={showDesktop ? desktopDrawings : []}
            ma={ma}
            ichimoku={ichimoku}
            cloudMode={cloudMode}
            volOn={volOn}
            strikesOn={strikesOn}
            patternsOn={patternsOn}
            muteTick={alertTick}
            onMuteChange={() => {
              setMuteState(readPatternMuteState(storage));
              setAlertTick((tick) => tick + 1);
            }}
          />
        ) : (
          <div className="empty">{ready && chart && chart.source === "none" ? "No candles for this symbol." : ""}</div>
        )}
      </main>
      )}
      <footer className="tools">
        <div className="tray" data-testid="bottom-bar">
          <ScrubPill
            label={pickerBubbleLabel(symbol ?? "Ticker")}
            testId="ticker-bubble"
            value={symbol ?? ""}
            wheelPlacement="up"
            options={hybridPhoneList(book, snapshot?.watchlist ?? [], snapshot?.quotes).map((row) => ({
              id: row.symbol,
              label: row.symbol,
              detail: row.kind === "watch" ? "Watch" : row.bucket ?? undefined,
            }))}
            onCommit={(next) => pickSymbol(next)}
            onTap={() => setPicker((current) => nextPhonePicker(current, "ticker"))}
            onHorizontalStep={stepTicker}
          />
          {screen === "chart" ? (
            <ScrubPill
              label={pickerBubbleLabel(phoneIntervalLabel(interval))}
              testId="timeframe-bubble"
              value={interval}
              wheelPlacement="up"
              options={PHONE_PICKER_INTERVALS.map((item) => ({ id: item.id, label: item.label, detail: item.title.replace(/ \(.*\)$/, "") }))}
              onCommit={(next) => pickInterval(next as PhoneInterval)}
              onTap={() => setPicker((current) => nextPhonePicker(current, "timeframe"))}
            />
          ) : null}
          <div className="screen-pills" role="tablist" aria-label="Phone screen">
            <button
              type="button"
              role="tab"
              aria-selected={screen === "chart"}
              className={screen === "chart" ? "bubble on" : "bubble"}
              data-testid="screen-chart"
              onClick={() => pickScreen("chart")}
            >
              Chart
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={screen === "brief"}
              className={screen === "brief" ? "bubble on" : "bubble"}
              data-testid="screen-brief"
              onClick={() => pickScreen("brief")}
            >
              Brief
            </button>
          </div>
          {screen === "chart" ? (
            <>
              <button
                type="button"
                className={picker === "views" ? "bubble on" : "bubble"}
                data-testid="views-bubble"
                aria-haspopup="dialog"
                aria-expanded={picker === "views"}
                onClick={() => setPicker((current) => nextPhonePicker(current, "views"))}
              >
                Views
              </button>
              <Tap pressed={phoneCloudModeOn(cloudMode)} testId="ichimoku-cloud" onClick={cycleCloud}>
                {phoneCloudModeLabel(cloudMode)}
              </Tap>
            </>
          ) : null}
        </div>
      </footer>
      {picker === "ticker" ? (
        <TickerSheet
          book={book.map((row) => row.symbol)}
          watchlist={snapshot?.watchlist ?? []}
          symbol={symbol}
          quotes={snapshot?.quotes}
          now={now}
          tab={tab}
          alerts={liveAlerts}
          mutedAlerts={mutedAlerts}
          showMuted={muteState.showMuted}
          alertFlash={alertFlash}
          onToggleShowMuted={() => {
            const next = { ...muteState, showMuted: !muteState.showMuted };
            writePatternMuteState(storage, next);
            setMuteState(next);
            setAlertTick((tick) => tick + 1);
          }}
          onOpenMutePopup={() => setMuteOpen(true)}
          onTab={pickTab}
          onPick={pickSymbol}
          onPickAlert={(alert) => {
            pickSymbol(alert.symbol, "book", false);
            pickInterval(alert.interval);
            setPatternsOn(true);
            writePhonePatterns(storage, true);
            pickScreen("chart");
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {picker === "timeframe" ? (
        <TimeframeSheet interval={interval} onPick={pickInterval} onClose={() => setPicker(null)} />
      ) : null}
      {muteOpen ? (
        <PhoneMuteSheet
          state={muteState}
          onChange={(next) => {
            writePatternMuteState(storage, next);
            setMuteState(next);
            setAlertTick((tick) => tick + 1);
          }}
          onClose={() => setMuteOpen(false)}
        />
      ) : null}
      {picker === "views" ? (
        <ViewsSheet
          options={viewOptions}
          state={{ patternsOn, smaOn, volOn, strikesOn, showDesktop }}
          onToggle={toggleView}
          onClose={() => setPicker(null)}
        />
      ) : null}
    </div>
  );
}

function TickerSheet({
  book,
  watchlist,
  symbol,
  quotes,
  now,
  tab,
  alerts,
  mutedAlerts = [],
  showMuted = false,
  alertFlash,
  onTab,
  onPick,
  onPickAlert,
  onToggleShowMuted,
  onOpenMutePopup,
  onClose,
}: {
  book: string[];
  watchlist: string[];
  symbol: string | null;
  quotes: PhoneSnapshot["quotes"];
  now: Date;
  tab: ListTab;
  alerts: PhonePatternAlert[];
  mutedAlerts?: PhonePatternAlert[];
  showMuted?: boolean;
  alertFlash: Record<string, "bullish" | "bearish" | "neutral">;
  onTab: (next: ListTab) => void;
  onPick: (symbol: string, list: ListTab) => void;
  onPickAlert: (alert: PhonePatternAlert) => void;
  onToggleShowMuted?: () => void;
  onOpenMutePopup?: () => void;
  onClose: () => void;
}) {
  return (
    <div className="picker-back" data-testid="ticker-sheet" onClick={onClose}>
      <div
        className="picker-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Tickers"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="picker-head">
          <strong>Tickers</strong>
          <div className="picker-tabs">
            <button type="button" className={tab === "book" ? "bubble on" : "bubble"} data-testid="list-book" onClick={() => onTab("book")}>
              Book
            </button>
            <button
              type="button"
              className={tab === "watchlist" ? "bubble on" : "bubble"}
              data-testid="list-watch"
              onClick={() => onTab("watchlist")}
            >
              Watch
            </button>
          </div>
        </div>
        <div className="picker-list">
          <TickerGroup title="Book" names={book} list="book" symbol={symbol} quotes={quotes} now={now} alertFlash={alertFlash} onPick={onPick} />
          <TickerGroup title="Watchlist" names={watchlist} list="watchlist" symbol={symbol} quotes={quotes} now={now} alertFlash={alertFlash} onPick={onPick} />
          <section className="picker-group" data-testid="pattern-alerts">
            <h2>Alerts</h2>
            {alerts.length === 0 ? <p className="picker-empty">No live pattern alerts</p> : null}
            {alerts.map((alert) => {
              const tone = alertFlash[alert.symbol.trim().toUpperCase()] ?? "neutral";
              return (
                <button
                  key={alert.patternId}
                  type="button"
                  className={`picker-row alert-row ${tone}`}
                  data-testid={`alert-${alert.symbol}`}
                  onClick={() => onPickAlert(alert)}
                >
                  <span className="alert-label">
                    <span className={`pattern-alert-flash alert-dot ${tone}`} aria-hidden="true" />
                    {alert.symbol} · {alert.formation}
                  </span>
                  <span className="meta">{alert.interval === "1wk" ? "Weekly" : "Daily"}</span>
                </button>
              );
            })}
            {showMuted
              ? mutedAlerts.map((alert) => (
                  <button
                    key={`muted-${alert.patternId}`}
                    type="button"
                    className="picker-row"
                    onClick={() => onPickAlert(alert)}
                  >
                    <span className="alert-label">
                      {alert.symbol} · {alert.formation}
                    </span>
                    <span className="meta">Muted</span>
                  </button>
                ))
              : null}
            <button type="button" className="picker-row" data-testid="pattern-show-muted" onClick={() => onToggleShowMuted?.()}>
              <span>{showMuted ? "Hide muted patterns" : "Show muted patterns"}</span>
            </button>
            <button type="button" className="picker-row" data-testid="pattern-mute-manage" onClick={() => onOpenMutePopup?.()}>
              <span>Manage muted patterns</span>
            </button>
          </section>
          {book.length === 0 && watchlist.length === 0 ? <p className="picker-empty">No tickers yet.</p> : null}
        </div>
      </div>
    </div>
  );
}

function TickerGroup({
  title,
  names,
  list,
  symbol,
  quotes,
  now,
  alertFlash,
  onPick,
}: {
  title: string;
  names: string[];
  list: ListTab;
  symbol: string | null;
  quotes: PhoneSnapshot["quotes"];
  now: Date;
  alertFlash: Record<string, "bullish" | "bearish" | "neutral">;
  onPick: (symbol: string, list: ListTab) => void;
}) {
  if (names.length === 0) return null;
  return (
    <section className="picker-group">
      <h2>{title}</h2>
      {names.map((name) => {
        const item = phoneReadout({ quote: quotes?.[name], now });
        const itemTone = changeTone(item.change.percent);
        const flash = alertFlash[name.trim().toUpperCase()];
        return (
          <button
            key={`${list}-${name}`}
            type="button"
            className={`${name === symbol ? "picker-row on" : "picker-row"}${flash ? ` alert-flash-row ${flash}` : ""}`}
            data-testid={`symbol-${name}`}
            onClick={() => onPick(name, list)}
          >
            <span className="alert-label">
              {flash ? <span className={`pattern-alert-flash alert-dot ${flash}`} aria-hidden="true" /> : null}
              {name}
            </span>
            <span className="picker-px">
              {item.price != null ? formatPx(item.price) : ""}
              {item.change.percent != null ? (
                <span className="chg" style={{ color: CHANGE_TONE_COLOR[itemTone] }}>
                  {formatListChange(item.change, "percent")}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </section>
  );
}

function ViewsSheet({
  options,
  state,
  onToggle,
  onClose,
}: {
  options: readonly PhoneViewOption[];
  state: {
    patternsOn: boolean;
    smaOn: readonly boolean[];
    volOn: boolean;
    strikesOn: boolean;
    showDesktop: boolean;
  };
  onToggle: (id: PhoneViewOption["id"]) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="picker-back"
      data-testid="views-sheet"
      onPointerDown={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        className="picker-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Views"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="picker-head">
          <strong>Views</strong>
        </div>
        <div className="picker-list">
          {options.map((item) => {
            const on = phoneViewOn(item.id, state);
            return (
              <button
                key={item.id}
                type="button"
                className={on ? "picker-row on" : "picker-row"}
                data-testid={item.id === "patterns" ? "chart-patterns" : `view-${item.id}`}
                aria-pressed={on}
                onClick={() => onToggle(item.id)}
              >
                <span>{item.label}</span>
                <span className="meta">{on ? "On" : "Off"} · {item.detail}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PhoneMuteSheet({
  state,
  onChange,
  onClose,
}: {
  state: PatternMuteState;
  onChange: (next: PatternMuteState) => void;
  onClose: () => void;
}) {
  return (
    <div className="picker-back" data-testid="pattern-mute-popup" onClick={onClose}>
      <div className="picker-sheet" role="dialog" aria-modal="true" aria-label="Mute patterns" onClick={(event) => event.stopPropagation()}>
        <div className="picker-head">
          <strong>Mute patterns</strong>
        </div>
        <div className="picker-list">
          {mutedPatternKindOptions().map((row) => {
            const muted = state.kinds.includes(row.kind);
            return (
              <button
                key={row.kind}
                type="button"
                className={muted ? "picker-row on" : "picker-row"}
                onClick={() => onChange(toggleMutedKind(state, row.kind as PatternKind))}
              >
                <span>{row.label}</span>
                <span className="meta">{muted ? "Muted" : "Shown"}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TimeframeSheet({
  interval,
  onPick,
  onClose,
}: {
  interval: PhoneInterval;
  onPick: (next: PhoneInterval) => void;
  onClose: () => void;
}) {
  return (
    <div className="picker-back" data-testid="timeframe-sheet" onClick={onClose}>
      <div
        className="picker-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Timeframe"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="picker-head">
          <strong>Timeframe</strong>
        </div>
        <div className="picker-list">
          {INTERVALS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === interval ? "picker-row on" : "picker-row"}
              data-testid={`interval-${item.id}`}
              onClick={() => onPick(item.id)}
            >
              <span>{item.label}</span>
              <span className="meta">{item.title.replace(/ \(.*\)$/, "")}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
