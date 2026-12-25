import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatPx } from "@/lib/charts/format";
import { changeTone, CHANGE_TONE_COLOR, dayChange, formatListChange, sortBookBySize } from "@/lib/charts/symbolList";
import { DEFAULT_INDICATORS, maLineLabel } from "@/lib/charts/indicatorSettings";
import type { Drawing, TrendExtend } from "@/lib/charts/drawings";
import type { ChartCandle } from "@/lib/charts/types";
import { drawingsForSymbol } from "@/lib/phoneCharts/drawings";
import { resolvePhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import {
  phoneIchimokuStored,
  readPhoneDesktopLines,
  readPhoneDrawings,
  readPhoneExtend,
  readPhoneIchimoku,
  readPhoneInterval,
  readPhoneList,
  readPhoneSma,
  readPhoneScreen,
  readPhoneSymbol,
  writePhoneDesktopLines,
  writePhoneDrawings,
  writePhoneExtend,
  writePhoneIchimoku,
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
  type PhonePerformance,
  type PhoneSnapshot,
} from "@/lib/phoneCharts/protocol";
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
  PHONE_PICKER_INTERVALS,
  nextPhonePicker,
  phoneIntervalLabel,
  pickerBubbleLabel,
  pickerClosesOnKey,
  type PhonePickerId,
} from "./picker";
import { Tap } from "./Tap";

type Tool = "crosshair" | "trend";
type ListTab = "book" | "watchlist";
type ChartLoad = { source: string; asOf: string | null; bars: ChartCandle[] };
type SnapshotBody = {
  snapshot?: PhoneSnapshot | null;
  drawings?: PhoneDrawingBook;
  ma?: PhoneMaRibbon | null;
  ichimoku?: PhoneIchimoku | null;
  performance?: PhonePerformance | null;
};
type PhoneScreen = "chart" | "brief";

const INTERVALS = PHONE_PICKER_INTERVALS;
const EXTEND: Array<{ id: TrendExtend; label: string }> = [
  { id: "none", label: "Off" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "both", label: "Both" },
];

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
  const [screen, setScreen] = useState<PhoneScreen>(() => readPhoneScreen(storage));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cloudOn, setCloudOn] = useState(() => readPhoneIchimoku(storage, DEFAULT_INDICATORS.ichimoku.visible));
  const [picker, setPicker] = useState<PhonePickerId>(null);
  const [showDesktop, setShowDesktop] = useState(() => readPhoneDesktopLines(storage));
  const [extend, setExtend] = useState<TrendExtend>(() => readPhoneExtend(storage));
  const [tool, setTool] = useState<Tool>("crosshair");
  const [drawings, setDrawings] = useState<Drawing[]>([]);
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
    if (!symbol) {
      setDrawings([]);
      return;
    }
    setDrawings(readPhoneDrawings(storage, symbol));
  }, [symbol, storage]);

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

  useEffect(() => {
    if (phoneIchimokuStored(storage)) return;
    setCloudOn(ichimokuSettings.visible);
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
    setTool("crosshair");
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

  function toggleCloud() {
    setCloudOn((on) => {
      writePhoneIchimoku(storage, !on);
      return !on;
    });
  }

  function pickExtend(next: TrendExtend) {
    setExtend(next);
    writePhoneExtend(storage, next);
    if (!symbol) return;
    setDrawings((current) => {
      if (current.length === 0) return current;
      const copy = current.slice();
      const lastDrawing = copy[copy.length - 1];
      if (!lastDrawing || lastDrawing.type !== "trend") return current;
      copy[copy.length - 1] = { ...lastDrawing, extend: next };
      writePhoneDrawings(storage, symbol, copy);
      return copy;
    });
  }

  function saveDrawings(next: Drawing[]) {
    setDrawings(next);
    if (symbol) writePhoneDrawings(storage, symbol, next);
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
          <span
            onPointerDown={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
          >
            <ScrubPill
              label={pickerBubbleLabel(symbol ?? "Ticker")}
              testId="ticker-bubble"
              value={symbol ?? ""}
              options={hybridPhoneList(book, snapshot?.watchlist ?? [], snapshot?.quotes).map((row) => ({
                id: row.symbol,
                label: row.symbol,
                detail: row.kind === "watch" ? "Watch" : row.bucket ?? undefined,
              }))}
              onCommit={(next) => pickSymbol(next)}
              onTap={() => setPicker((current) => nextPhonePicker(current, "ticker"))}
              onHorizontalStep={stepTicker}
            />
          </span>
          {screen === "chart" ? (
            <span
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
            >
              <ScrubPill
                label={pickerBubbleLabel(phoneIntervalLabel(interval))}
                testId="timeframe-bubble"
                value={interval}
                options={PHONE_PICKER_INTERVALS.map((item) => ({ id: item.id, label: item.label, detail: item.title.replace(/ \(.*\)$/, "") }))}
                onCommit={(next) => pickInterval(next as PhoneInterval)}
                onTap={() => setPicker((current) => nextPhonePicker(current, "timeframe"))}
              />
            </span>
          ) : (
            <button type="button" className="bubble" data-testid="back-chart" onClick={() => pickScreen("chart")}>
              ← Chart
            </button>
          )}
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
          onPickSymbol={(next) => pickSymbol(next)}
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
        {desktopDrawings.length > 0 ? (
          <div className="desk-eye">
            <Tap pressed={showDesktop} testId="desktop-lines" onClick={toggleDesktop}>
              <Eye open={showDesktop} />
              Desktop
            </Tap>
          </div>
        ) : null}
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
            drawings={drawings}
            desktopDrawings={showDesktop ? desktopDrawings : []}
            ma={ma}
            ichimoku={ichimoku}
            cloudOn={cloudOn}
            extend={extend}
            tool={tool}
            onDrawings={saveDrawings}
            onTool={setTool}
          />
        ) : (
          <div className="empty">{ready && chart && chart.source === "none" ? "No candles for this symbol." : ""}</div>
        )}
      </main>
      )}
      {screen === "chart" ? (
      <footer className="tools">
        <div className="tray">
          <Tap pressed={cloudOn} testId="ichimoku-cloud" onClick={toggleCloud}>
            Cloud
          </Tap>
          <span className="gap" />
          {ribbon.map((setting, index) =>
            ribbonOn && setting.visible ? (
              <Tap
                key={`${setting.type}-${setting.period}-${index}`}
                pressed={smaOn[index] !== false}
                testId={`sma-${setting.period}`}
                onClick={() => toggleSma(index)}
              >
                {maLineLabel(setting)}
              </Tap>
            ) : null,
          )}
          <span className="gap" />
          <Tap pressed={tool === "crosshair"} testId="tool-crosshair" onClick={() => setTool("crosshair")}>
            Cross
          </Tap>
          <Tap pressed={tool === "trend"} testId="tool-trend" onClick={() => setTool("trend")}>
            Trend
          </Tap>
          <span className="gap" />
          {EXTEND.map((item) => (
            <Tap key={item.id} pressed={extend === item.id} testId={`extend-${item.id}`} onClick={() => pickExtend(item.id)}>
              {item.label}
            </Tap>
          ))}
        </div>
      </footer>
      ) : null}
      {picker === "ticker" ? (
        <TickerSheet
          book={book.map((row) => row.symbol)}
          watchlist={snapshot?.watchlist ?? []}
          symbol={symbol}
          quotes={snapshot?.quotes}
          now={now}
          tab={tab}
          onTab={pickTab}
          onPick={pickSymbol}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {picker === "timeframe" ? (
        <TimeframeSheet interval={interval} onPick={pickInterval} onClose={() => setPicker(null)} />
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
  onTab,
  onPick,
  onClose,
}: {
  book: string[];
  watchlist: string[];
  symbol: string | null;
  quotes: PhoneSnapshot["quotes"];
  now: Date;
  tab: ListTab;
  onTab: (next: ListTab) => void;
  onPick: (symbol: string, list: ListTab) => void;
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
          <TickerGroup title="Book" names={book} list="book" symbol={symbol} quotes={quotes} now={now} onPick={onPick} />
          <TickerGroup title="Watchlist" names={watchlist} list="watchlist" symbol={symbol} quotes={quotes} now={now} onPick={onPick} />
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
  onPick,
}: {
  title: string;
  names: string[];
  list: ListTab;
  symbol: string | null;
  quotes: PhoneSnapshot["quotes"];
  now: Date;
  onPick: (symbol: string, list: ListTab) => void;
}) {
  if (names.length === 0) return null;
  return (
    <section className="picker-group">
      <h2>{title}</h2>
      {names.map((name) => {
        const item = phoneReadout({ quote: quotes?.[name], now });
        const itemTone = changeTone(item.change.percent);
        return (
          <button
            key={`${list}-${name}`}
            type="button"
            className={name === symbol ? "picker-row on" : "picker-row"}
            data-testid={`symbol-${name}`}
            onClick={() => onPick(name, list)}
          >
            <span>{name}</span>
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

function Eye({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M1.5 8s2.2-3.5 6.5-3.5S14.5 8 14.5 8s-2.2 3.5-6.5 3.5S1.5 8 1.5 8z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      {open ? <circle cx="8" cy="8" r="1.6" fill="currentColor" /> : <path d="M3 13L13 3" stroke="currentColor" strokeWidth="1.4" />}
    </svg>
  );
}
