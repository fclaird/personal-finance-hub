import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatPx } from "@/lib/charts/format";
import { changeTone, CHANGE_TONE_COLOR, dayChange, formatListChange, sortBySizeBucket } from "@/lib/charts/symbolList";
import { DEFAULT_INDICATORS, maLineLabel } from "@/lib/charts/indicatorSettings";
import { PICKER_INTERVALS } from "@/lib/charts/intervals";
import type { Drawing, TrendExtend } from "@/lib/charts/drawings";
import type { ChartCandle } from "@/lib/charts/types";
import { drawingsForSymbol } from "@/lib/phoneCharts/drawings";
import {
  readPhoneDesktopLines,
  readPhoneDrawings,
  readPhoneExtend,
  readPhoneInterval,
  readPhoneList,
  readPhoneSma,
  readPhoneSymbol,
  writePhoneDesktopLines,
  writePhoneDrawings,
  writePhoneExtend,
  writePhoneInterval,
  writePhoneList,
  writePhoneSma,
  writePhoneSymbol,
} from "@/lib/phoneCharts/prefs";
import { isPhoneInterval, type PhoneDrawingBook, type PhoneInterval, type PhoneMaRibbon, type PhoneSnapshot } from "@/lib/phoneCharts/protocol";
import { phoneReadout } from "@/lib/phoneCharts/readout";
import { snapshotNeedsSync } from "@/lib/phoneCharts/syncRequest";

import { ChartPane } from "./ChartPane";
import { Tap } from "./Tap";

type Tool = "crosshair" | "trend";
type ListTab = "book" | "watchlist";
type ChartLoad = { source: string; asOf: string | null; bars: ChartCandle[] };
type SnapshotBody = {
  snapshot?: PhoneSnapshot | null;
  drawings?: PhoneDrawingBook;
  ma?: PhoneMaRibbon | null;
};

const INTERVALS = PICKER_INTERVALS.filter((item): item is (typeof PICKER_INTERVALS)[number] & { id: PhoneInterval } => isPhoneInterval(item.id));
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
  const [showDesktop, setShowDesktop] = useState(() => readPhoneDesktopLines(storage));
  const [extend, setExtend] = useState<TrendExtend>(() => readPhoneExtend(storage));
  const [tool, setTool] = useState<Tool>("crosshair");
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [chart, setChart] = useState<ChartLoad | null>(null);
  const [dailyBars, setDailyBars] = useState<ChartCandle[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const refreshGen = useRef(0);
  const swipe = useRef<{ x: number; y: number } | null>(null);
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

  const book = useMemo(() => sortBySizeBucket(snapshot?.book ?? []), [snapshot]);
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
  }, [symbol, interval, snapshot?.asOf]);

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
  }, [symbol, interval, ma, snapshot?.asOf]);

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

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") void askSync(snapshot?.asOf);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [askSync, snapshot?.asOf]);

  const row = book.find((item) => item.symbol === symbol) ?? null;
  const desktopDrawings = symbol ? drawingsForSymbol(desktopBook, symbol) : [];
  const ribbon = ma && ma.lines.length > 0 ? ma.lines : DEFAULT_INDICATORS.ma;
  const ribbonOn = ma ? ma.visible : true;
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

  function pickSymbol(next: string) {
    setSymbol(next);
    setTool("crosshair");
    writePhoneSymbol(storage, next);
  }

  function pickInterval(next: PhoneInterval) {
    setInterval(next);
    writePhoneInterval(storage, next);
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
          <h1>{symbol ?? "Charts"}</h1>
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
        </div>
        <div className="chips">
          <Tap pressed={tab === "book"} testId="list-book" onClick={() => pickTab("book")}>
            Book
          </Tap>
          <Tap pressed={tab === "watchlist"} testId="list-watch" onClick={() => pickTab("watchlist")}>
            Watch
          </Tap>
          {names.length === 0 ? (
            <span className="meta">{ready ? (tab === "book" ? "No book yet" : "Watchlist is empty") : ""}</span>
          ) : (
            names.map((name) => {
              const bucket = book.find((item) => item.symbol === name)?.bucket;
              const item = phoneReadout({ quote: snapshot?.quotes?.[name], now });
              const itemTone = changeTone(item.change.percent);
              return (
                <button
                  key={name}
                  type="button"
                  className={name === symbol ? "chip on" : "chip"}
                  data-testid={`symbol-${name}`}
                  onClick={() => pickSymbol(name)}
                >
                  <span>{name}</span>
                  {tab === "book" && bucket ? <span className="bucket">{bucket}</span> : null}
                  {item.price != null ? <span className="px">{formatPx(item.price)}</span> : null}
                  {item.change.percent != null ? (
                    <span className="chg" style={{ color: CHANGE_TONE_COLOR[itemTone] }}>
                      {formatListChange(item.change, "percent")}
                    </span>
                  ) : null}
                  {item.extended ? (
                    <span className="ext" title={item.extended.phase === "premarket" ? "Premarket" : "After hours"}>
                      {item.extended.phase === "premarket" ? "☀" : "☾"} {formatPx(item.extended.price)}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </header>
      <main className="chart-wrap">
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
            bars={bars}
            interval={interval}
            dailyBars={interval === "1d" ? bars : dailyBars}
            smaOn={smaOn}
            lines={row?.lines ?? []}
            cost={row?.cost ?? null}
            quote={symbol ? (snapshot?.quotes?.[symbol] ?? null) : null}
            drawings={drawings}
            desktopDrawings={showDesktop ? desktopDrawings : []}
            ma={ma}
            extend={extend}
            tool={tool}
            onDrawings={saveDrawings}
            onTool={setTool}
          />
        ) : (
          <div className="empty">{ready && chart && chart.source === "none" ? "No candles for this symbol." : ""}</div>
        )}
      </main>
      <footer className="tools">
        <div className="tray">
          {INTERVALS.map((item) => (
            <Tap key={item.id} pressed={interval === item.id} testId={`interval-${item.id}`} onClick={() => pickInterval(item.id)}>
              {item.label}
            </Tap>
          ))}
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
