"use client";

import { useEffect, useRef } from "react";

import {
  HOMILY_GUIDE,
  HOMILY_MACD_DEA,
  HOMILY_MACD_DIF,
  HOMILY_MACD_DOWN,
  HOMILY_MACD_UP,
  HOMILY_MCDX_BANKER,
  HOMILY_MCDX_FCHIPS,
  HOMILY_MCDX_HOT,
  HOMILY_MCDX_LCHIPS,
  HOMILY_MCDX_PCHIPS,
  HOMILY_MCDX_RETAIL,
  HOMILY_RSI_14,
  HOMILY_RSI_24,
  HOMILY_RSI_9,
  HOMILY_TE_DOWN,
  HOMILY_TE_TOWER_DOWN,
  HOMILY_TE_TOWER_UP,
  HOMILY_TE_UP,
} from "@/lib/charts/homily/palette";
import type { HomilySuite } from "@/lib/charts/homily/suite";
import type { ChartCandle } from "@/lib/charts/types";

type PaneKind = "te" | "mcdx" | "macd" | "rsi";

type Props = {
  candles: readonly ChartCandle[];
  suite: HomilySuite;
  panes: PaneKind[];
  visibleRange: { from: number; to: number } | null;
  hover: number | null;
  mcdxMode: "rsi" | "cyq";
};

export function HomilyPanes({ candles, suite, panes, visibleRange, hover, mcdxMode }: Props) {
  if (panes.length === 0) return null;
  return (
    <div className="shrink-0 border-t border-zinc-800 bg-[#131722]" data-homily-panes>
      {panes.map((pane) => (
        <HomilyPane
          key={pane}
          kind={pane}
          candles={candles}
          suite={suite}
          visibleRange={visibleRange}
          hover={hover}
          mcdxMode={mcdxMode}
        />
      ))}
    </div>
  );
}

function HomilyPane({
  kind,
  candles,
  suite,
  visibleRange,
  hover,
  mcdxMode,
}: {
  kind: PaneKind;
  candles: readonly ChartCandle[];
  suite: HomilySuite;
  visibleRange: { from: number; to: number } | null;
  hover: number | null;
  mcdxMode: "rsi" | "cyq";
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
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
    ctx.fillStyle = "#131722";
    ctx.fillRect(0, 0, width, height);
    const n = candles.length;
    const from = visibleRange?.from ?? Math.max(0, n - 180);
    const to = visibleRange?.to ?? n + 8;
    const span = Math.max(1, to - from);
    const xOf = (index: number) => ((index - from) / span) * width;
    const barW = Math.max(1, (width / span) * 0.62);
    if (kind === "macd" && suite.macd) drawMacd(ctx, suite.macd, xOf, barW, width, height);
    if (kind === "rsi" && suite.rsi) drawRsi(ctx, suite.rsi, xOf, width, height);
    if (kind === "te" && suite.te) drawTe(ctx, suite.te, xOf, barW, width, height);
    if (kind === "mcdx") drawMcdx(ctx, suite, mcdxMode, xOf, barW, width, height);
    if (hover != null && hover >= 0 && hover < n) {
      const x = xOf(hover);
      ctx.strokeStyle = "rgba(228, 228, 231, 0.35)";
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    ctx.fillStyle = "#E4E4E7";
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(paneTitle(kind, mcdxMode), 8, 12);
  }, [kind, candles, suite, visibleRange, hover, mcdxMode]);

  return (
    <div ref={hostRef} className="relative h-[92px] w-full border-b border-zinc-800">
      <canvas ref={canvasRef} className="absolute inset-0" />
    </div>
  );
}

function paneTitle(kind: PaneKind, mode: "rsi" | "cyq"): string {
  if (kind === "macd") return "MACD 12 26 9";
  if (kind === "rsi") return "RSI 9 14 24";
  if (kind === "te") return "TE Trend Expert";
  return mode === "cyq" ? "MCDX CYQ" : "MCDX RSI";
}

function drawGuides(ctx: CanvasRenderingContext2D, levels: number[], yOf: (v: number) => number, width: number) {
  ctx.save();
  ctx.strokeStyle = HOMILY_GUIDE;
  ctx.setLineDash([3, 4]);
  ctx.lineWidth = 1;
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#D4D4D8";
  ctx.textAlign = "right";
  for (const level of levels) {
    const y = yOf(level);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    ctx.fillText(String(level), width - 4, y - 2);
  }
  ctx.restore();
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  values: ReadonlyArray<number | null>,
  xOf: (i: number) => number,
  yOf: (v: number) => number,
  color: string,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value == null || !Number.isFinite(value)) {
      started = false;
      continue;
    }
    const x = xOf(i);
    const y = yOf(value);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function drawMacd(
  ctx: CanvasRenderingContext2D,
  rows: NonNullable<HomilySuite["macd"]>,
  xOf: (i: number) => number,
  barW: number,
  width: number,
  height: number,
) {
  let max = 0.0001;
  for (const row of rows) {
    for (const value of [row.dif, row.dea, row.hist]) {
      if (value != null) max = Math.max(max, Math.abs(value));
    }
  }
  const yOf = (v: number) => height / 2 - (v / max) * (height * 0.38);
  drawGuides(ctx, [0], yOf, width);
  for (let i = 0; i < rows.length; i++) {
    const hist = rows[i]!.hist;
    if (hist == null) continue;
    const x = xOf(i);
    const y0 = yOf(0);
    const y1 = yOf(hist);
    ctx.fillStyle = hist >= 0 ? HOMILY_MACD_UP : HOMILY_MACD_DOWN;
    ctx.fillRect(x - barW / 2, Math.min(y0, y1), barW, Math.max(1, Math.abs(y1 - y0)));
  }
  drawLine(ctx, rows.map((row) => row.dif), xOf, yOf, HOMILY_MACD_DIF);
  drawLine(ctx, rows.map((row) => row.dea), xOf, yOf, HOMILY_MACD_DEA);
}

function drawRsi(
  ctx: CanvasRenderingContext2D,
  rsi: NonNullable<HomilySuite["rsi"]>,
  xOf: (i: number) => number,
  width: number,
  height: number,
) {
  const yOf = (v: number) => height - 8 - (v / 100) * (height - 20);
  drawGuides(ctx, [20, 50, 80], yOf, width);
  drawLine(ctx, rsi.rsi9, xOf, yOf, HOMILY_RSI_9);
  drawLine(ctx, rsi.rsi14, xOf, yOf, HOMILY_RSI_14);
  drawLine(ctx, rsi.rsi24, xOf, yOf, HOMILY_RSI_24);
}

function drawTe(
  ctx: CanvasRenderingContext2D,
  te: NonNullable<HomilySuite["te"]>,
  xOf: (i: number) => number,
  barW: number,
  width: number,
  height: number,
) {
  let min = Infinity;
  let max = -Infinity;
  for (const line of te.lines) {
    for (const value of line.values) {
      if (value == null) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  for (const value of te.tower) {
    if (value == null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    min = 0;
    max = 1;
  }
  const yOf = (v: number) => height - 8 - ((v - min) / (max - min)) * (height - 20);
  for (let i = 1; i < te.tower.length; i++) {
    const prev = te.tower[i - 1];
    const cur = te.tower[i];
    if (prev == null || cur == null) continue;
    const x = xOf(i);
    const y0 = yOf(prev);
    const y1 = yOf(cur);
    ctx.fillStyle = cur >= prev ? HOMILY_TE_TOWER_UP : HOMILY_TE_TOWER_DOWN;
    ctx.fillRect(x - barW / 2, Math.min(y0, y1), barW, Math.max(1, Math.abs(y1 - y0)));
  }
  for (const line of te.lines) {
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < line.values.length; i++) {
      const value = line.values[i];
      if (value == null) {
        started = false;
        continue;
      }
      const x = xOf(i);
      const y = yOf(value);
      ctx.strokeStyle = line.rising[i] === false ? HOMILY_TE_DOWN : HOMILY_TE_UP;
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y);
      }
    }
  }
}

function drawMcdx(
  ctx: CanvasRenderingContext2D,
  suite: HomilySuite,
  mode: "rsi" | "cyq",
  xOf: (i: number) => number,
  barW: number,
  width: number,
  height: number,
) {
  const yOf = (v: number) => height - 8 - (v / 100) * (height - 20);
  drawGuides(ctx, [25, 50, 75, 90], yOf, width);
  if (mode === "rsi" && suite.mcdxRsi) {
    ctx.fillStyle = HOMILY_MCDX_RETAIL;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(0, yOf(100), width, yOf(0) - yOf(100));
    ctx.globalAlpha = 1;
    for (let i = 0; i < suite.mcdxRsi.length; i++) {
      const row = suite.mcdxRsi[i]!;
      const x = xOf(i);
      if (row.banker != null) {
        ctx.fillStyle = HOMILY_MCDX_BANKER;
        ctx.fillRect(x - barW / 2, yOf(row.banker), barW, yOf(0) - yOf(row.banker));
      }
      if (row.hotMoney != null) {
        ctx.fillStyle = HOMILY_MCDX_HOT;
        const base = row.banker ?? 0;
        ctx.fillRect(x - barW / 2, yOf(base + row.hotMoney), barW, Math.max(1, yOf(base) - yOf(base + row.hotMoney)));
      }
    }
    return;
  }
  if (mode === "cyq" && suite.mcdxCyq) {
    drawLine(ctx, suite.mcdxCyq.map((row) => row.pchips), xOf, yOf, HOMILY_MCDX_PCHIPS);
    drawLine(ctx, suite.mcdxCyq.map((row) => row.lchips), xOf, yOf, HOMILY_MCDX_LCHIPS);
    drawLine(ctx, suite.mcdxCyq.map((row) => row.fchips), xOf, yOf, HOMILY_MCDX_FCHIPS);
    drawLine(ctx, suite.mcdxCyq.map((row) => row.pchipsMa), xOf, yOf, "#FCA5A5");
    drawLine(ctx, suite.mcdxCyq.map((row) => row.lchipsMa), xOf, yOf, "#86EFAC");
    drawLine(ctx, suite.mcdxCyq.map((row) => row.fchipsMa), xOf, yOf, "#FDE68A");
  }
}
