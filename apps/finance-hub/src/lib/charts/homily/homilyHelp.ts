import {
  HOMILY_BBE_BLUE,
  HOMILY_BBE_RED,
  HOMILY_CHIP,
  HOMILY_GCAND_BEAR,
  HOMILY_GCAND_BULL,
  HOMILY_GCAND_TURN_DOWN,
  HOMILY_GCAND_TURN_UP,
  HOMILY_HVN,
  HOMILY_SQUEEZE_SWATCH,
  HOMILY_SQUEEZE_LINE,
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

export const HOMILY_HELP_IDS = [
  "suite",
  "macd",
  "rsi",
  "mcdx",
  "mcdxMode",
  "te",
  "bbe",
  "gcand",
  "cyq",
  "hvn",
  "squeeze",
  "fullSuite",
] as const;

export type HomilyHelpId = (typeof HOMILY_HELP_IDS)[number];

export type HomilyHelpSwatch = {
  color: string;
  label: string;
};

export type HomilyHelpEntry = {
  id: HomilyHelpId;
  title: string;
  placement: string;
  params: string;
  summary: string;
  legend: HomilyHelpSwatch[];
  signals: string[];
  note: string;
  subtitle?: string;
};

export const HOMILY_HELP: Record<HomilyHelpId, HomilyHelpEntry> = {
  suite: {
    id: "suite",
    title: "Homily suite",
    placement: "Main chart + lower panes",
    params: "Master switch",
    summary:
      "Optional Homily-style overlays and panes. The master switch shows or hides every enabled tool. Existing 20D/50D/200D averages and Ichimoku stay as they are.",
    legend: [
      { color: HOMILY_BBE_RED, label: "Trend / banker red" },
      { color: HOMILY_BBE_BLUE, label: "Trend / HVN blue" },
      { color: HOMILY_CHIP, label: "Chip histogram yellow" },
    ],
    signals: [
      "Turn the master On with every tool still Off and the full suite appears.",
      "Turn any single tool On and the master switch comes on with it.",
      "Turn the master Off to hide the suite without forgetting which tools were selected.",
    ],
    note: "Community TDX-style proxies, not Homily PC binaries. Squeeze / Exhaustion Zone is a separate custom proxy and stays off until you turn it on.",
  },
  macd: {
    id: "macd",
    title: "MACD",
    placement: "Lower pane",
    params: "12 / 26 / 9",
    summary: "Standard MACD of the close. DIF is the fast-minus-slow EMA spread, DEA is the 9-bar signal, and the histogram is 2 × (DIF − DEA).",
    legend: [
      { color: HOMILY_MACD_DIF, label: "DIF" },
      { color: HOMILY_MACD_DEA, label: "DEA / signal" },
      { color: HOMILY_MACD_UP, label: "Histogram above zero" },
      { color: HOMILY_MACD_DOWN, label: "Histogram below zero" },
    ],
    signals: [
      "DIF crossing above DEA is a momentum turn up; crossing below is a turn down.",
      "A growing histogram means the spread is widening in that direction.",
      "Zero-line crosses mark when the 12 EMA is above or below the 26 EMA.",
    ],
    note: "Exact Appel MACD. Histogram uses the Chinese 2× convention.",
  },
  rsi: {
    id: "rsi",
    title: "Triple RSI",
    placement: "Lower pane",
    params: "9 / 14 / 24",
    summary: "Three Wilder RSI lines on a 0–100 scale, with guides at 20, 50, and 80.",
    legend: [
      { color: HOMILY_RSI_9, label: "RSI 9" },
      { color: HOMILY_RSI_14, label: "RSI 14" },
      { color: HOMILY_RSI_24, label: "RSI 24" },
    ],
    signals: [
      "RSI 9 leads; RSI 24 is the slower backdrop.",
      "A push through 50 shows which side of the range has control.",
      "Readings near 80 or 20 flag stretched momentum, not an automatic reversal.",
    ],
    note: "Exact Wilder RSI. No volume or chip data.",
  },
  mcdx: {
    id: "mcdx",
    title: "MCDX",
    placement: "Lower pane",
    params: "Guides 25 / 50 / 75 / 90",
    summary: "Multicolor momentum pane. RSI mode stacks Banker and Hot Money over a green Retailer wash. CYQ mode plots profitable, locked, and floating chip shares.",
    legend: [
      { color: HOMILY_MCDX_BANKER, label: "Banker / PCHIPS red" },
      { color: HOMILY_MCDX_HOT, label: "Hot Money / FCHIPS yellow" },
      { color: HOMILY_MCDX_RETAIL, label: "Retailer wash green" },
      { color: HOMILY_MCDX_LCHIPS, label: "LCHIPS green (CYQ mode)" },
    ],
    signals: [
      "In RSI mode, a tall red Banker stack means RSI(50) is well above 50.",
      "In CYQ mode, PCHIPS near 90–100 means most chips sit below 0.9 × close.",
      "Watch the 8-bar averages in CYQ mode; they smooth the three chip shares.",
    ],
    note: "Use MCDX mode to switch the RSI proxy and the CYQ chip model.",
  },
  mcdxMode: {
    id: "mcdxMode",
    title: "MCDX mode",
    placement: "Lower pane",
    params: "RSI or CYQ",
    summary: "Chooses how the MCDX pane is computed. RSI needs only closes. CYQ uses the chip-distribution engine and volume.",
    legend: [
      { color: HOMILY_MCDX_BANKER, label: "RSI: Banker = clamp(1.5×(RSI50−50), 0, 20)×5" },
      { color: HOMILY_MCDX_HOT, label: "RSI: Hot Money = clamp(0.7×(RSI40−30), 0, 20)×5" },
      { color: HOMILY_MCDX_PCHIPS, label: "CYQ: PCHIPS = WINNER(0.9×C)×100" },
      { color: HOMILY_MCDX_FCHIPS, label: "CYQ: FCHIPS between 0.9×C and 1.1×C" },
      { color: HOMILY_MCDX_LCHIPS, label: "CYQ: LCHIPS = 100 − WINNER(1.1×C)×100" },
    ],
    signals: [
      "RSI mode is a dual-RSI momentum proxy and does not use volume.",
      "CYQ mode sums PCHIPS + LCHIPS + FCHIPS to 100%.",
      "If float is missing, CYQ falls back to a volume-ratio turnover proxy.",
    ],
    note: "RSI mode is the Mango2Juice-style proxy. CYQ mode is the chip-backed 六彩神龙 approximation.",
  },
  te: {
    id: "te",
    title: "TE Trend Expert",
    placement: "Lower pane",
    params: "7 FORCAST(6) lines + TOWERC",
    summary: "Seven triple-EMA forecast lines on typical price (O+H+L+C)/4, plus red/green tower bars from the TOWERC forecast.",
    legend: [
      { color: HOMILY_TE_UP, label: "Line rising magenta" },
      { color: HOMILY_TE_DOWN, label: "Line falling green" },
      { color: HOMILY_TE_TOWER_UP, label: "Tower rising red" },
      { color: HOMILY_TE_TOWER_DOWN, label: "Tower falling green" },
    ],
    signals: [
      "Most lines magenta means the short-to-medium forecasts are rising together.",
      "A flip from magenta to green across several lines is a trend fade.",
      "Tower bars show the bar-to-bar change in TOWERC, not price itself.",
    ],
    note: "Community TDX 趋势王 port. Period triples run from [3,6,9] through [21,34,68].",
  },
  bbe: {
    id: "bbe",
    title: "BBE ribbon",
    placement: "Main chart overlay",
    params: "EMA 8 / 11 / 14 / 17, FORCAST 6",
    summary: "Filled ribbon between the fast and slow forecast lines of A1 = (3C+O+H+L)/6. Red when fast ≥ slow, blue when fast < slow.",
    legend: [
      { color: HOMILY_BBE_RED, label: "Fast ≥ slow, mid-term uptrend" },
      { color: HOMILY_BBE_BLUE, label: "Fast < slow, mid-term downtrend" },
    ],
    signals: [
      "A blue ribbon through a washout marks the mid-term downtrend still in force.",
      "The flip from blue to red is the mid-term trend change this proxy is built to show.",
      "Ribbon color is independent of the default SMA lines.",
    ],
    note: "Community TDX Swing King / 波段王 proxy. Native Homily BBE is encrypted.",
  },
  gcand: {
    id: "gcand",
    title: "GCAND candles",
    placement: "Main chart overlay",
    params: "KDJ 9 / 3 / 3",
    summary: "Recolors candles from KDJ J versus 50. Price values stay the same; only the candle colors change.",
    legend: [
      { color: HOMILY_GCAND_TURN_UP, label: "Red: J crosses up through 50" },
      { color: HOMILY_GCAND_TURN_DOWN, label: "Yellow: J crosses down through 50" },
      { color: HOMILY_GCAND_BULL, label: "Dark blue: J ≥ 50, uptrend continues" },
      { color: HOMILY_GCAND_BEAR, label: "Cyan: J < 50, downtrend continues" },
    ],
    signals: [
      "A red candle after cyan is the bullish J-cross.",
      "A yellow candle after dark blue is the bearish J-cross.",
      "Long runs of dark blue or cyan show the KDJ state holding.",
    ],
    note: "Community GCAND state machine. Turning this off restores the usual green/red candles.",
  },
  cyq: {
    id: "cyq",
    title: "Chip distribution",
    placement: "Main chart overlay",
    params: "150 bins, 210-bar window",
    summary: "Right-rail yellow histogram of estimated cost basis. Profit % is the share of chips at or below the close; Hung Up % is the rest.",
    legend: [
      { color: HOMILY_CHIP, label: "Chip mass by price" },
      { color: "#FDE68A", label: "Profit % label" },
      { color: "#E4E4E7", label: "Hung Up % label" },
    ],
    signals: [
      "Profit % near 100 at a high means most estimated chips are in profit.",
      "A tall yellow bulge marks the price where the most chips sit.",
      "Hung Up % rising on a drop shows more chips trapped above the close.",
    ],
    note: "Triangular turnover-decay CYQ. Uses float or shares outstanding when cached; otherwise a volume-ratio turnover proxy.",
  },
  hvn: {
    id: "hvn",
    title: "HVN rays",
    placement: "Main chart overlay",
    params: "Top CYQ peaks",
    summary: "Horizontal blue bands at the strongest chip-distribution peaks. They mark high-volume / high-chip prices that often act as support or resistance.",
    legend: [{ color: HOMILY_HVN, label: "HVN momentum ray" }],
    signals: [
      "A ray under price is a candidate support shelf from older chips.",
      "A ray overhead is a candidate supply shelf.",
      "Rays come from the same CYQ histogram as Chip distribution.",
    ],
    note: "Peaks are taken from the current CYQ snapshot. Rays outside the candle scale are omitted and do not widen autoscale.",
  },
  squeeze: {
    id: "squeeze",
    title: "Squeeze / Exhaustion Zone",
    subtitle: "Custom Squeeze Proxy (Not Homily Volatility Hole)",
    placement: "Main chart overlay",
    params: "BB 20×2 · KC 20×1.5 ATR · ATR(14) 100-bar percentile",
    summary:
      "Custom Squeeze Proxy (Not Homily Volatility Hole). A bar is a compression bar when Bollinger Bands sit inside Keltner Channels (BB upper < KC upper and BB lower > KC lower) or when ATR(14) is below the 20th percentile of the last 100 ATR readings, and price is near or inside the BBE ribbon. Contiguous runs of at least 3 bars become a zone.",
    legend: [
      { color: HOMILY_SQUEEZE_SWATCH, label: "Translucent squeeze box" },
      { color: HOMILY_SQUEEZE_LINE, label: "Upper / lower breakout borders" },
      { color: HOMILY_BBE_BLUE, label: "Blue ribbon: downtrend / bottoming zone" },
      { color: HOMILY_BBE_RED, label: "Red ribbon: uptrend / topping zone" },
    ],
    signals: [
      "BB inside KC is the classic compression test: 20-bar SMA ± 2.0 SD sits inside 20-bar EMA ± 1.5 × ATR(20).",
      "ATR percentile < 20% marks a quiet tape even when the bands have not fully nested.",
      "The box high and low are breakout / invalidation levels. This overlay does not change price autoscaling.",
    ],
    note: "Custom Squeeze Proxy (Not Homily Volatility Hole). Off by default. Community BB/KC/ATR math only.",
  },
  fullSuite: {
    id: "fullSuite",
    title: "Turn on full suite",
    placement: "Indicator menu",
    params: "All 9 tools",
    summary: "Turns the master switch on and enables MACD, Triple RSI, MCDX, TE, BBE ribbon, GCAND, chip distribution, HVN rays, and Squeeze / Exhaustion Zone together.",
    legend: [
      { color: HOMILY_BBE_RED, label: "Main-chart ribbon / candles" },
      { color: HOMILY_CHIP, label: "Chip rail" },
      { color: HOMILY_MACD_DEA, label: "Lower-pane studies" },
    ],
    signals: [
      "Use this when you want the whole Homily layout in one click.",
      "MCDX keeps the current RSI or CYQ mode.",
      "Reset to defaults turns every Homily tool back off.",
    ],
    note: "Does not change SMA, Ichimoku, or other existing chart defaults.",
  },
};

export function homilyHelpEntry(id: HomilyHelpId): HomilyHelpEntry {
  return HOMILY_HELP[id];
}
