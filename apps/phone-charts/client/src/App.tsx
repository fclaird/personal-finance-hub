import { useEffect, useMemo, useState } from "react";

import { changeTone, CHANGE_TONE_COLOR, dayChange, formatListChange, sortBySizeBucket } from "@/lib/charts/symbolList";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { PICKER_INTERVALS } from "@/lib/charts/intervals";
import type { Drawing, TrendExtend } from "@/lib/charts/drawings";
import type { ChartCandle } from "@/lib/charts/types";
import {
  readPhoneDrawings,
  readPhoneExtend,
  readPhoneInterval,
  readPhoneList,
  readPhoneSma,
  readPhoneSymbol,
  writePhoneDrawings,
  writePhoneExtend,
  writePhoneInterval,
  writePhoneList,
  writePhoneSma,
  writePhoneSymbol,
} from "@/lib/phoneCharts/prefs";
import { isPhoneInterval, type PhoneInterval, type PhoneSnapshot } from "@/lib/phoneCharts/protocol";

import { ChartPane } from "./ChartPane";

type Tool = "crosshair" | "trend";
type ListTab = "book" | "watchlist";
type ChartLoad = { source: string; asOf: string | null; bars: ChartCandle[] };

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
  const [extend, setExtend] = useState<TrendExtend>(() => readPhoneExtend(storage));
  const [tool, setTool] = useState<Tool>("crosshair");
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [chart, setChart] = useState<ChartLoad | null>(null);

  useEffect(() => {
    let dead = false;
    fetch("/api/snapshot", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ snapshot?: PhoneSnapshot | null }>)
      .then((body) => {
        if (!dead) setSnapshot(body.snapshot ?? null);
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
    let dead = false;
    setChart(null);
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
  }, [symbol, interval]);

  const row = book.find((item) => item.symbol === symbol) ?? null;
  const bars = chart?.bars ?? [];
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const move = dayChange(last?.close ?? null, prev?.close ?? null);
  const tone = changeTone(move.percent);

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
    const next = smaOn.map((on, i) => (i === index ? !on : on));
    setSmaOn(next);
    writePhoneSma(storage, next);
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
        <div className="title-row">
          <h1>{symbol ?? "Charts"}</h1>
          {bars.length > 1 ? (
            <span className="chg" style={{ color: CHANGE_TONE_COLOR[tone] }}>
              {formatListChange(move, "percent")}
            </span>
          ) : null}
          <span className="meta" data-testid="source">
            {!ready ? "" : chart == null ? "loading" : chart.source === "none" ? "no data" : `${chart.source} · ${formatAsOf(chart.asOf)}`}
          </span>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "book"} data-testid="list-book" onClick={() => pickTab("book")}>
            Book
          </button>
          <button type="button" role="tab" aria-selected={tab === "watchlist"} data-testid="list-watch" onClick={() => pickTab("watchlist")}>
            Watchlist
          </button>
        </div>
        <div className="chips">
          {names.length === 0 ? (
            <span className="meta">{ready ? (tab === "book" ? "No book yet" : "Watchlist is empty") : ""}</span>
          ) : (
            names.map((name) => {
              const bucket = book.find((item) => item.symbol === name)?.bucket;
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
                </button>
              );
            })
          )}
        </div>
      </header>
      <main className="chart-wrap">
        {symbol && bars.length > 0 ? (
          <ChartPane
            key={`${symbol}:${interval}`}
            bars={bars}
            smaOn={smaOn}
            lines={row?.lines ?? []}
            drawings={drawings}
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
        <div className="row">
          {INTERVALS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={interval === item.id}
              data-testid={`interval-${item.id}`}
              onClick={() => pickInterval(item.id as PhoneInterval)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="row">
          <span className="tag">SMA</span>
          {DEFAULT_INDICATORS.ma.map((setting, index) => (
            <button key={setting.period} type="button" aria-pressed={smaOn[index] === true} data-testid={`sma-${setting.period}`} onClick={() => toggleSma(index)}>
              {setting.period}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" aria-pressed={tool === "crosshair"} data-testid="tool-crosshair" onClick={() => setTool("crosshair")}>
            Cross
          </button>
          <button type="button" aria-pressed={tool === "trend"} data-testid="tool-trend" onClick={() => setTool("trend")}>
            Trend
          </button>
          <span className="tag">Extend</span>
          {EXTEND.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={extend === item.id}
              data-testid={`extend-${item.id}`}
              onClick={() => pickExtend(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}
