import {
  BB_COLOR,
  BMSB_EMA,
  BMSB_SMA,
  ICHIMOKU_BASE,
  ICHIMOKU_CONVERSION,
  ICHIMOKU_LAGGING,
  ICHIMOKU_SPAN_A,
  ICHIMOKU_SPAN_B,
  SMA_20,
  SMA_200,
  SMA_200W,
  SMA_50,
  VWAP_COLOR,
  CANDLE_DOWN,
  CANDLE_UP,
} from "@/lib/charts/palette";

export type LineWidthSetting = 1 | 2 | 3 | 4;

export type MaType = "sma" | "ema";

/** Bar = the chart's own candles. Day and week use daily history, not intraday bars. */
export type MaBasis = "bar" | "day" | "week";

export type MaSetting = {
  period: number;
  type: MaType;
  basis: MaBasis;
  color: string;
  width: LineWidthSetting;
  visible: boolean;
};

export function defaultMaLines(): MaSetting[] {
  return [
    { period: 20, type: "sma", basis: "day", color: SMA_20, width: 2, visible: true },
    { period: 50, type: "sma", basis: "day", color: SMA_50, width: 2, visible: true },
    { period: 200, type: "sma", basis: "day", color: SMA_200, width: 2, visible: true },
    { period: 200, type: "sma", basis: "week", color: SMA_200W, width: 2, visible: false },
  ];
}

/** Legend text. Day and week marks are only used when the average is computed on that calendar. */
export function maLineLabel(line: Pick<MaSetting, "period" | "type" | "basis">): string {
  const prefix = line.type === "ema" ? "E" : "";
  if (line.basis === "day") return `${prefix}${line.period}D`;
  if (line.basis === "week") return `${prefix}${line.period}W`;
  return `${prefix}${line.period}`;
}

/** Cap so the chart can keep a fixed pool of line series. */
export const MAX_MA_LINES = 8;

export type IndicatorSettings = {
  /** Master switch for the moving-average ribbon. Per-line `visible` still applies when this is on. */
  maVisible: boolean;
  ma: MaSetting[];
  ichimoku: {
    visible: boolean;
    conversion: number;
    base: number;
    span: number;
    displacement: number;
    width: LineWidthSetting;
    conversionColor: string;
    baseColor: string;
    spanAColor: string;
    spanBColor: string;
    laggingColor: string;
    conversionVisible: boolean;
    baseVisible: boolean;
    spanAVisible: boolean;
    spanBVisible: boolean;
    laggingVisible: boolean;
    cloudVisible: boolean;
    conversionWidth: LineWidthSetting;
    baseWidth: LineWidthSetting;
    spanAWidth: LineWidthSetting;
    spanBWidth: LineWidthSetting;
    laggingWidth: LineWidthSetting;
  };
  bb: {
    visible: boolean;
    period: number;
    mult: number;
    color: string;
    width: LineWidthSetting;
    midVisible: boolean;
    upVisible: boolean;
    loVisible: boolean;
    fillVisible: boolean;
    upColor: string;
    loColor: string;
    midWidth: LineWidthSetting;
    upWidth: LineWidthSetting;
    loWidth: LineWidthSetting;
  };
  bmsb: {
    visible: boolean;
    smaPeriod: number;
    emaPeriod: number;
    smaColor: string;
    emaColor: string;
    width: LineWidthSetting;
    smaVisible: boolean;
    emaVisible: boolean;
    fillVisible: boolean;
    smaWidth: LineWidthSetting;
    emaWidth: LineWidthSetting;
  };
  vwap: { visible: boolean; color: string; width: LineWidthSetting };
  volume: { visible: boolean; up: string; down: string; upVisible: boolean; downVisible: boolean };
  profile: {
    visible: boolean;
    bins: number;
    up: string;
    down: string;
    upVisible: boolean;
    downVisible: boolean;
    /** Histogram opacity in percent. Missing on older saves stays at 85. */
    opacity: number;
  };
  book: { visible: boolean };
  /** Horizontal share-weighted cost. Missing on older saves stays on. */
  costBasis: { visible: boolean };
  /** Extended print on daily and higher charts, and on intraday charts when Ext is off. Missing on older saves stays on. */
  extendedLine: { visible: boolean };
  /**
   * Optional classic chart-pattern overlay. Missing on older saves stays off so
   * the ribbon, Ichimoku, and other defaults do not change.
   */
  patterns: { visible: boolean };
  /**
   * Optional Homily-style suite. Missing on older saves stays fully off so the
   * 20D/50D/200D ribbon, 200W toggle, and Ichimoku defaults do not change.
   */
  homily: HomilySettings;
};

export type HomilyMcdxMode = "rsi" | "cyq";

export type HomilySettings = {
  visible: boolean;
  macd: boolean;
  rsi: boolean;
  mcdx: boolean;
  mcdxMode: HomilyMcdxMode;
  te: boolean;
  bbe: boolean;
  gcand: boolean;
  cyq: boolean;
  hvn: boolean;
  /** Volatility Hole overlay (community BB/KC/ATR proxy). Missing on older saves stays off. */
  squeeze: boolean;
};

export const DEFAULT_HOMILY: HomilySettings = {
  visible: false,
  macd: false,
  rsi: false,
  mcdx: false,
  mcdxMode: "rsi",
  te: false,
  bbe: false,
  gcand: false,
  cyq: false,
  hvn: false,
  squeeze: false,
};

export const DEFAULT_INDICATORS: IndicatorSettings = {
  maVisible: true,
  ma: defaultMaLines(),
  ichimoku: {
    visible: true,
    conversion: 9,
    base: 26,
    span: 52,
    displacement: 26,
    width: 2,
    conversionColor: ICHIMOKU_CONVERSION,
    baseColor: ICHIMOKU_BASE,
    spanAColor: ICHIMOKU_SPAN_A,
    spanBColor: ICHIMOKU_SPAN_B,
    laggingColor: ICHIMOKU_LAGGING,
    conversionVisible: true,
    baseVisible: true,
    spanAVisible: true,
    spanBVisible: true,
    laggingVisible: true,
    cloudVisible: true,
    conversionWidth: 2,
    baseWidth: 2,
    spanAWidth: 2,
    spanBWidth: 2,
    laggingWidth: 2,
  },
  bb: {
    visible: false,
    period: 20,
    mult: 2,
    color: BB_COLOR,
    width: 2,
    midVisible: true,
    upVisible: true,
    loVisible: true,
    fillVisible: true,
    upColor: BB_COLOR,
    loColor: BB_COLOR,
    midWidth: 2,
    upWidth: 2,
    loWidth: 2,
  },
  bmsb: {
    visible: false,
    smaPeriod: 20,
    emaPeriod: 21,
    smaColor: BMSB_SMA,
    emaColor: BMSB_EMA,
    width: 2,
    smaVisible: true,
    emaVisible: true,
    fillVisible: true,
    smaWidth: 2,
    emaWidth: 2,
  },
  vwap: { visible: false, color: VWAP_COLOR, width: 2 },
  volume: { visible: false, up: CANDLE_UP, down: CANDLE_DOWN, upVisible: true, downVisible: true },
  profile: { visible: false, bins: 24, up: CANDLE_UP, down: CANDLE_DOWN, upVisible: true, downVisible: true, opacity: 85 },
  book: { visible: true },
  costBasis: { visible: true },
  extendedLine: { visible: true },
  patterns: { visible: false },
  homily: { ...DEFAULT_HOMILY },
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export const PROFILE_OPACITY_MIN = 10;
export const PROFILE_OPACITY_MAX = 100;
export const PROFILE_OPACITY_DEFAULT = 85;

export function clampProfileOpacity(value: unknown, fallback = PROFILE_OPACITY_DEFAULT): number {
  return clampInt(value, PROFILE_OPACITY_MIN, PROFILE_OPACITY_MAX, fallback);
}

function clampWidth(value: unknown, fallback: LineWidthSetting): LineWidthSetting {
  const n = clampInt(value, 1, 4, fallback);
  return n as LineWidthSetting;
}

/** A per-line width wins. Older saves stored one width for the whole indicator. */
function partWidth(specific: unknown, shared: unknown, fallback: LineWidthSetting): LineWidthSetting {
  if (specific != null && specific !== "") return clampWidth(specific, fallback);
  if (shared != null && shared !== "") return clampWidth(shared, fallback);
  return fallback;
}

function colorOr(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function sanitizeIndicatorSettings(raw: unknown): IndicatorSettings {
  const base = DEFAULT_INDICATORS;
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const ma = Array.isArray(src.ma) ? sanitizeMaList(src.ma) : base.ma.map((row) => ({ ...row }));
  const maVisible = flag(src.maVisible, true);
  const ich = src.ichimoku && typeof src.ichimoku === "object" ? (src.ichimoku as Record<string, unknown>) : {};
  const bb = src.bb && typeof src.bb === "object" ? (src.bb as Record<string, unknown>) : {};
  const bmsb = src.bmsb && typeof src.bmsb === "object" ? (src.bmsb as Record<string, unknown>) : {};
  const vwap = src.vwap && typeof src.vwap === "object" ? (src.vwap as Record<string, unknown>) : {};
  const volume = src.volume && typeof src.volume === "object" ? (src.volume as Record<string, unknown>) : {};
  const profile = src.profile && typeof src.profile === "object" ? (src.profile as Record<string, unknown>) : {};
  const book = src.book && typeof src.book === "object" ? (src.book as Record<string, unknown>) : {};
  const costBasis = src.costBasis && typeof src.costBasis === "object" ? (src.costBasis as Record<string, unknown>) : {};
  const extendedLine = src.extendedLine && typeof src.extendedLine === "object" ? (src.extendedLine as Record<string, unknown>) : {};
  const patterns = src.patterns && typeof src.patterns === "object" ? (src.patterns as Record<string, unknown>) : {};
  const homily = src.homily && typeof src.homily === "object" ? (src.homily as Record<string, unknown>) : {};
  return {
    maVisible,
    ma,
    ichimoku: {
      visible: flag(ich.visible, base.ichimoku.visible),
      conversion: clampInt(ich.conversion, 1, 200, base.ichimoku.conversion),
      base: clampInt(ich.base, 1, 200, base.ichimoku.base),
      span: clampInt(ich.span, 1, 400, base.ichimoku.span),
      displacement: clampInt(ich.displacement, 1, 100, base.ichimoku.displacement),
      width: clampWidth(ich.width, base.ichimoku.width),
      conversionColor: colorOr(ich.conversionColor, base.ichimoku.conversionColor),
      baseColor: colorOr(ich.baseColor, base.ichimoku.baseColor),
      spanAColor: colorOr(ich.spanAColor, base.ichimoku.spanAColor),
      spanBColor: colorOr(ich.spanBColor, base.ichimoku.spanBColor),
      laggingColor: colorOr(ich.laggingColor, base.ichimoku.laggingColor),
      conversionVisible: flag(ich.conversionVisible, base.ichimoku.conversionVisible),
      baseVisible: flag(ich.baseVisible, base.ichimoku.baseVisible),
      spanAVisible: flag(ich.spanAVisible, base.ichimoku.spanAVisible),
      spanBVisible: flag(ich.spanBVisible, base.ichimoku.spanBVisible),
      laggingVisible: flag(ich.laggingVisible, base.ichimoku.laggingVisible),
      cloudVisible: flag(ich.cloudVisible, base.ichimoku.cloudVisible),
      conversionWidth: partWidth(ich.conversionWidth, ich.width, base.ichimoku.conversionWidth),
      baseWidth: partWidth(ich.baseWidth, ich.width, base.ichimoku.baseWidth),
      spanAWidth: partWidth(ich.spanAWidth, ich.width, base.ichimoku.spanAWidth),
      spanBWidth: partWidth(ich.spanBWidth, ich.width, base.ichimoku.spanBWidth),
      laggingWidth: partWidth(ich.laggingWidth, ich.width, base.ichimoku.laggingWidth),
    },
    bb: {
      visible: flag(bb.visible, base.bb.visible),
      period: clampInt(bb.period, 2, 400, base.bb.period),
      mult: Math.min(5, Math.max(0.5, Number.isFinite(Number(bb.mult)) ? Number(bb.mult) : base.bb.mult)),
      color: colorOr(bb.color, base.bb.color),
      width: partWidth(bb.midWidth, bb.width, base.bb.width),
      midVisible: flag(bb.midVisible, base.bb.midVisible),
      upVisible: flag(bb.upVisible, base.bb.upVisible),
      loVisible: flag(bb.loVisible, base.bb.loVisible),
      fillVisible: flag(bb.fillVisible, base.bb.fillVisible),
      upColor: colorOr(bb.upColor ?? bb.color, base.bb.upColor),
      loColor: colorOr(bb.loColor ?? bb.color, base.bb.loColor),
      midWidth: partWidth(bb.midWidth, bb.width, base.bb.midWidth),
      upWidth: partWidth(bb.upWidth, bb.width, base.bb.upWidth),
      loWidth: partWidth(bb.loWidth, bb.width, base.bb.loWidth),
    },
    bmsb: {
      visible: flag(bmsb.visible, base.bmsb.visible),
      smaPeriod: clampInt(bmsb.smaPeriod, 2, 100, base.bmsb.smaPeriod),
      emaPeriod: clampInt(bmsb.emaPeriod, 2, 100, base.bmsb.emaPeriod),
      smaColor: colorOr(bmsb.smaColor, base.bmsb.smaColor),
      emaColor: colorOr(bmsb.emaColor, base.bmsb.emaColor),
      width: partWidth(bmsb.smaWidth, bmsb.width, base.bmsb.width),
      smaVisible: flag(bmsb.smaVisible, base.bmsb.smaVisible),
      emaVisible: flag(bmsb.emaVisible, base.bmsb.emaVisible),
      fillVisible: flag(bmsb.fillVisible, base.bmsb.fillVisible),
      smaWidth: partWidth(bmsb.smaWidth, bmsb.width, base.bmsb.smaWidth),
      emaWidth: partWidth(bmsb.emaWidth, bmsb.width, base.bmsb.emaWidth),
    },
    vwap: {
      visible: flag(vwap.visible, base.vwap.visible),
      color: colorOr(vwap.color, base.vwap.color),
      width: clampWidth(vwap.width, base.vwap.width),
    },
    volume: {
      visible: flag(volume.visible, base.volume.visible),
      up: colorOr(volume.up, base.volume.up),
      down: colorOr(volume.down, base.volume.down),
      upVisible: flag(volume.upVisible, base.volume.upVisible),
      downVisible: flag(volume.downVisible, base.volume.downVisible),
    },
    profile: {
      visible: flag(profile.visible, base.profile.visible),
      bins: clampInt(profile.bins, 8, 80, base.profile.bins),
      up: colorOr(profile.up, base.profile.up),
      down: colorOr(profile.down, base.profile.down),
      upVisible: flag(profile.upVisible, base.profile.upVisible),
      downVisible: flag(profile.downVisible, base.profile.downVisible),
      opacity: profile.opacity === undefined ? base.profile.opacity : clampProfileOpacity(profile.opacity, base.profile.opacity),
    },
    book: { visible: flag(book.visible, base.book.visible) },
    costBasis: { visible: flag(costBasis.visible, base.costBasis.visible) },
    extendedLine: { visible: flag(extendedLine.visible, base.extendedLine.visible) },
    patterns: { visible: flag(patterns.visible, base.patterns.visible) },
    homily: {
      visible: flag(homily.visible, base.homily.visible),
      macd: flag(homily.macd, base.homily.macd),
      rsi: flag(homily.rsi, base.homily.rsi),
      mcdx: flag(homily.mcdx, base.homily.mcdx),
      mcdxMode: homily.mcdxMode === "cyq" ? "cyq" : "rsi",
      te: flag(homily.te, base.homily.te),
      bbe: flag(homily.bbe, base.homily.bbe),
      gcand: flag(homily.gcand, base.homily.gcand),
      cyq: flag(homily.cyq, base.homily.cyq),
      hvn: flag(homily.hvn, base.homily.hvn),
      squeeze: flag(homily.squeeze, base.homily.squeeze),
    },
  };
}

export const INDICATOR_SETTINGS_KEY = "fh.chart.indicators.v1";

type SettingsStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function readIndicatorSettings(storage: Pick<SettingsStorage, "getItem">): IndicatorSettings {
  try {
    const raw = storage.getItem(INDICATOR_SETTINGS_KEY);
    if (!raw) return sanitizeIndicatorSettings(DEFAULT_INDICATORS);
    return sanitizeIndicatorSettings(JSON.parse(raw) as unknown);
  } catch {
    return sanitizeIndicatorSettings(DEFAULT_INDICATORS);
  }
}

export function writeIndicatorSettings(storage: Pick<SettingsStorage, "setItem">, settings: IndicatorSettings): void {
  storage.setItem(INDICATOR_SETTINGS_KEY, JSON.stringify(sanitizeIndicatorSettings(settings)));
}

export type IndicatorResetKey = "ma" | "ichimoku" | "bb" | "bmsb" | "vwap" | "volume" | "profile" | "patterns" | "homily";

export function resetIndicator(settings: IndicatorSettings, key: IndicatorResetKey, maIndex?: number): IndicatorSettings {
  if (key === "ma") {
    if (maIndex == null) {
      return { ...settings, maVisible: true, ma: DEFAULT_INDICATORS.ma.map((row) => ({ ...row })) };
    }
    const fallback = DEFAULT_INDICATORS.ma[maIndex];
    if (!fallback) return settings;
    return {
      ...settings,
      ma: settings.ma.map((row, i) => (i === maIndex ? { ...fallback } : row)),
    };
  }
  if (key === "ichimoku") return { ...settings, ichimoku: { ...DEFAULT_INDICATORS.ichimoku } };
  if (key === "bb") return { ...settings, bb: { ...DEFAULT_INDICATORS.bb } };
  if (key === "bmsb") return { ...settings, bmsb: { ...DEFAULT_INDICATORS.bmsb } };
  if (key === "vwap") return { ...settings, vwap: { ...DEFAULT_INDICATORS.vwap } };
  if (key === "volume") return { ...settings, volume: { ...DEFAULT_INDICATORS.volume } };
  if (key === "profile") return { ...settings, profile: { ...DEFAULT_INDICATORS.profile } };
  if (key === "patterns") return { ...settings, patterns: { ...DEFAULT_INDICATORS.patterns } };
  return { ...settings, homily: { ...DEFAULT_HOMILY } };
}

export function homilyDrawn(settings: IndicatorSettings) {
  const h = settings.homily;
  const on = h.visible;
  return {
    macd: on && h.macd,
    rsi: on && h.rsi,
    mcdx: on && h.mcdx,
    te: on && h.te,
    bbe: on && h.bbe,
    gcand: on && h.gcand,
    cyq: on && h.cyq,
    hvn: on && h.hvn,
    squeeze: on && h.squeeze,
    mcdxMode: h.mcdxMode,
    anyPane: on && (h.macd || h.rsi || h.mcdx || h.te),
    any: on && (h.macd || h.rsi || h.mcdx || h.te || h.bbe || h.gcand || h.cyq || h.hvn || h.squeeze),
  };
}

function sanitizeMaList(raw: unknown[]): MaSetting[] {
  const out: MaSetting[] = [];
  for (const item of raw) {
    if (out.length >= MAX_MA_LINES) break;
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const fallback = DEFAULT_INDICATORS.ma[out.length] ?? DEFAULT_INDICATORS.ma[DEFAULT_INDICATORS.ma.length - 1]!;
    const type: MaType = row.type === "ema" ? "ema" : "sma";
    const basis: MaBasis = row.basis === "day" || row.basis === "week" || row.basis === "bar" ? row.basis : "bar";
    out.push({
      period: clampInt(row.period, 1, 400, fallback.period),
      type,
      basis,
      color: colorOr(row.color, fallback.color),
      width: clampWidth(row.width, fallback.width),
      visible: flag(row.visible, true),
    });
  }
  return out;
}

function shown(master: boolean, part: boolean): boolean {
  return master && part;
}

/** Which lines and fills the chart should draw for the current settings. */
export function indicatorVisibility(settings: IndicatorSettings) {
  const ich = settings.ichimoku;
  const bb = settings.bb;
  const band = settings.bmsb;
  return {
    ma: settings.ma.map((row) => settings.maVisible && row.visible),
    conversion: shown(ich.visible, ich.conversionVisible),
    base: shown(ich.visible, ich.baseVisible),
    spanA: shown(ich.visible, ich.spanAVisible),
    spanB: shown(ich.visible, ich.spanBVisible),
    lagging: shown(ich.visible, ich.laggingVisible),
    cloud: shown(ich.visible, ich.cloudVisible),
    bbMid: shown(bb.visible, bb.midVisible),
    bbUp: shown(bb.visible, bb.upVisible),
    bbLo: shown(bb.visible, bb.loVisible),
    bbFill: shown(bb.visible, bb.fillVisible),
    bmsbSma: shown(band.visible, band.smaVisible),
    bmsbEma: shown(band.visible, band.emaVisible),
    bmsbFill: shown(band.visible, band.fillVisible),
    vwap: settings.vwap.visible,
    volume: settings.volume.visible && (settings.volume.upVisible || settings.volume.downVisible),
    volumeUp: shown(settings.volume.visible, settings.volume.upVisible),
    volumeDown: shown(settings.volume.visible, settings.volume.downVisible),
    profileUp: shown(settings.profile.visible, settings.profile.upVisible),
    profileDown: shown(settings.profile.visible, settings.profile.downVisible),
    patterns: settings.patterns.visible,
    homily: homilyDrawn(settings),
  };
}

export type IndicatorVisibility = ReturnType<typeof indicatorVisibility>;
