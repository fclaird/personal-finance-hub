import {
  HOMILY_BBE_BLUE,
  HOMILY_BBE_RED,
  HOMILY_CHIP,
  HOMILY_GCAND_BEAR,
  HOMILY_GCAND_BULL,
  HOMILY_GCAND_TURN_DOWN,
  HOMILY_GCAND_TURN_UP,
  HOMILY_HVN_LINE,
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
  HOMILY_RSI_12,
  HOMILY_RSI_24,
  HOMILY_RSI_6,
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

const SECONDARY = "Secondary context — weigh Volatility Hole first";

export const HOMILY_HELP: Record<HomilyHelpId, HomilyHelpEntry> = {
  suite: {
    id: "suite",
    title: "Homily suite",
    subtitle: "Volatility Hole is the #1 Primary Signal",
    placement: "Main chart + lower panes",
    params: "Master switch",
    summary:
      "Homily / Singapore stack. Volatility Hole is the #1 primary buy/sell signal. Ribbons, candles, momentum bars, Technical Expert, whale bars, MACD, and 3-Set RSI are secondary supporting context.",
    legend: [
      { color: HOMILY_SQUEEZE_LINE, label: "Volatility Hole — #1 Primary Signal" },
      { color: HOMILY_BBE_RED, label: "Trend / banker red" },
      { color: HOMILY_BBE_BLUE, label: "Trend / HVN blue" },
      { color: HOMILY_CHIP, label: "Chip histogram yellow" },
    ],
    signals: [
      "Read the Volatility Hole first. Every other panel is secondary context.",
      "Turn the master On with every tool still Off and the full suite appears, including the Volatility Hole.",
      "Turn the master Off to hide the suite without forgetting which tools were selected.",
    ],
    note: "Community TDX-style proxies, not Homily PC binaries. Among all the indicators, the Volatility Hole matters most. The other panels provide supporting context.",
  },
  macd: {
    id: "macd",
    title: "MACD",
    subtitle: SECONDARY,
    placement: "Lower pane · Panel 4",
    params: "12 / 26 / 9",
    summary:
      "Panel 4 MACD. Below zero is usually a downtrend / bearish momentum. Above zero is usually an uptrend / bullish momentum. Fast and slow lines crossing and curling mark the momentum shift.",
    legend: [
      { color: HOMILY_MACD_DIF, label: "Fast line (DIF 12/26)" },
      { color: HOMILY_MACD_DEA, label: "Slow / signal line (9)" },
      { color: HOMILY_MACD_UP, label: "Histogram above zero" },
      { color: HOMILY_MACD_DOWN, label: "Histogram below zero" },
    ],
    signals: [
      "MACD below zero → usually downward trend / bearish momentum.",
      "MACD above zero → usually uptrend / bullish momentum.",
      "Fast and slow lines cross and curl up → bullish signal.",
      "Fast and slow lines cross and curl down → bearish signal.",
    ],
    note: "Secondary context — weigh Volatility Hole first. Exact Appel MACD. Histogram uses the Chinese 2× convention.",
  },
  rsi: {
    id: "rsi",
    title: "3-Set RSI",
    subtitle: SECONDARY,
    placement: "Lower pane · Panel 5",
    params: "6 / 12 / 24",
    summary:
      "Three RSI periods tracked together (6 / 12 / 24). RSI around 20–30 is oversold. RSI around 80–95+ is overbought. Compare prior lows across all three sets.",
    legend: [
      { color: HOMILY_RSI_6, label: "RSI 6" },
      { color: HOMILY_RSI_12, label: "RSI 12" },
      { color: HOMILY_RSI_24, label: "RSI 24" },
    ],
    signals: [
      "RSI around 20–30 = oversold (potential buy indicator).",
      "RSI around 80–95+ = overbought (potential sell signal).",
      "Comparing prior lows across the three sets helps identify bottoms.",
      "When all three curl up together → typically bullish. When they curl down together → typically bearish.",
    ],
    note: "Secondary context — weigh Volatility Hole first. Exact Wilder RSI. No volume or chip data.",
  },
  mcdx: {
    id: "mcdx",
    title: "Whale Accumulation / Distribution",
    subtitle: SECONDARY,
    placement: "Lower pane · Panel 3",
    params: "Guides 25 / 50 / 75 / 90",
    summary:
      "Panel 3 whale vs retail accumulation. Red bars are whales, green bars are retail, yellow bars are daily traders. Horizontal guides sit at 25 / 50 / 75 / 90.",
    legend: [
      { color: HOMILY_MCDX_BANKER, label: "Whales / banker red bars" },
      { color: HOMILY_MCDX_RETAIL, label: "Retail green bars" },
      { color: HOMILY_MCDX_HOT, label: "Daily traders yellow bars (ignore)" },
      { color: HOMILY_MCDX_LCHIPS, label: "LCHIPS green (CYQ mode)" },
    ],
    signals: [
      "25% or above → Whales start to show signs of life (early interest building).",
      "50% → Stock starts to gain more momentum.",
      "75%+ → Strong surge potential. Don't chase.",
      "90% → Potential signs of topping out soon. Start to lock in profits.",
      "Retail green bars should largely disappear for a clean run higher. Longer green bars raise the odds of a drop or sharper decline.",
      "A clear decrease in retail accumulation over days, weeks, or months is often a reliable bottoming signal.",
      "Yellow bars = daily traders (generally ignore).",
    ],
    note: "Secondary context — weigh Volatility Hole first. Use MCDX mode to switch the RSI proxy and the CYQ chip model.",
  },
  mcdxMode: {
    id: "mcdxMode",
    title: "MCDX mode",
    subtitle: SECONDARY,
    placement: "Lower pane · Panel 3",
    params: "RSI or CYQ",
    summary: "Chooses how the whale / retail pane is computed. RSI needs only closes. CYQ uses the chip-distribution engine and volume.",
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
    note: "Secondary context — weigh Volatility Hole first. RSI mode is the Mango2Juice-style proxy. CYQ mode is the chip-backed 六彩神龙 approximation.",
  },
  te: {
    id: "te",
    title: "Technical Expert",
    subtitle: SECONDARY,
    placement: "Lower pane · Panel 2",
    params: "7 FORCAST(6) lines + TOWERC",
    summary:
      "Panel 2 mirrors Panel 1 logic. Red bars = bullish sentiment. Green bars = bearish sentiment. Purple line = mid-term uptrend. Green line = mid-term downtrend.",
    legend: [
      { color: HOMILY_TE_TOWER_UP, label: "Red bars = bullish sentiment" },
      { color: HOMILY_TE_TOWER_DOWN, label: "Green bars = bearish sentiment" },
      { color: HOMILY_TE_UP, label: "Purple line = mid-term uptrend" },
      { color: HOMILY_TE_DOWN, label: "Green line = mid-term downtrend" },
    ],
    signals: [
      "Red bars = Bullish sentiment.",
      "Green bars = Bearish sentiment.",
      "Purple line = Mid-term uptrend line.",
      "Green line = Mid-term downtrend line.",
    ],
    note: "Secondary context — weigh Volatility Hole first. Community TDX 趋势王 port. Period triples run from [3,6,9] through [21,34,68].",
  },
  bbe: {
    id: "bbe",
    title: "Ribbons",
    subtitle: SECONDARY,
    placement: "Main chart overlay · Panel 1",
    params: "EMA 8 / 11 / 14 / 17, FORCAST 6",
    summary:
      "Mid-term bias ribbons. Red ribbon = mid-term uptrend. Blue ribbon = mid-term downtrend. A red or blue ribbon can still contain both red and yellow short-term candles.",
    legend: [
      { color: HOMILY_BBE_RED, label: "Red ribbon = mid-term uptrend" },
      { color: HOMILY_BBE_BLUE, label: "Blue ribbon = mid-term downtrend" },
    ],
    signals: [
      "Red ribbon — Middle-term uptrend.",
      "Blue ribbon — Middle-term downtrend.",
      "A red or blue ribbon can still contain both red and yellow candles. The ribbon shows the broader bias; individual candles show shorter-term shifts.",
      "Always weigh the Volatility Hole and momentum bars first.",
    ],
    note: "Secondary context — weigh Volatility Hole first. Community TDX Swing King / 波段王 proxy. Native Homily BBE is encrypted.",
  },
  gcand: {
    id: "gcand",
    title: "4-color candles",
    subtitle: SECONDARY,
    placement: "Main chart overlay · Panel 1",
    params: "KDJ 9 / 3 / 3",
    summary:
      "Short-term bias candles. Red = bullish shift, Yellow = bearish shift, Dark blue = uptrend continues, Light blue = downtrend continues. Price values stay the same; only the candle colors change.",
    legend: [
      { color: HOMILY_GCAND_TURN_UP, label: "Red candle — bullish shift" },
      { color: HOMILY_GCAND_TURN_DOWN, label: "Yellow candle — bearish shift" },
      { color: HOMILY_GCAND_BULL, label: "Dark blue candle — uptrend continues" },
      { color: HOMILY_GCAND_BEAR, label: "Light blue candle — downtrend continues" },
    ],
    signals: [
      "Red candle — Bullish signal (short-term uptrend bias).",
      "Yellow candle — Bearish signal (short-term downtrend bias).",
      "Dark blue candle — Uptrend continues.",
      "Light blue candle — Downtrend continues.",
    ],
    note: "Secondary context — weigh Volatility Hole first. Community GCAND state machine. Turning this off restores the usual green/red candles.",
  },
  cyq: {
    id: "cyq",
    title: "Chip distribution",
    subtitle: SECONDARY,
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
    note: "Secondary context — weigh Volatility Hole first. Triangular turnover-decay CYQ. Uses float or shares outstanding when cached; otherwise a volume-ratio turnover proxy.",
  },
  hvn: {
    id: "hvn",
    title: "Momentum bars",
    subtitle: SECONDARY,
    placement: "Main chart overlay · Panel 1",
    params: "Top CYQ peaks",
    summary:
      "Blue horizontal transaction-concentration bars. They mark the zones where the biggest transactions occur and act as strong support or resistance.",
    legend: [{ color: HOMILY_HVN_LINE, label: "Blue momentum bar" }],
    signals: [
      "Momentum bars (blue horizontal bars) mark the zones where the biggest transactions occur.",
      "Price above the momentum bar → gaining momentum.",
      "Price below the momentum bar → losing momentum.",
      "These act as strong support or resistance. Always weigh the Volatility Hole first.",
    ],
    note: "Secondary context — weigh Volatility Hole first. Peaks come from the current CYQ snapshot. Bars outside the candle scale are omitted and do not widen autoscale.",
  },
  squeeze: {
    id: "squeeze",
    title: "Volatility Hole",
    subtitle: "#1 Primary Signal",
    placement: "Main chart overlay · Panel 1",
    params: "BB 20×2 · KC 20×1.5 ATR · ATR(14) 100-bar percentile",
    summary:
      "The Volatility Hole is the key indicator that highlights the most reliable buy and sell signals. It is the #1 primary buy/sell signal. All other Homily panels are secondary supporting context.",
    legend: [
      { color: HOMILY_SQUEEZE_SWATCH, label: "Volatility Hole box" },
      { color: HOMILY_SQUEEZE_LINE, label: "Upper / lower validation borders" },
      { color: HOMILY_BBE_BLUE, label: "Blue ribbon: downtrend / bottoming zone" },
      { color: HOMILY_BBE_RED, label: "Red ribbon: uptrend / topping zone" },
    ],
    signals: [
      "The Volatility Hole is the key indicator that highlights the most reliable buy and sell signals.",
      "A hole on a falling blue ribbon is a possible bottom / buy zone. A hole on a red ribbon is a possible topping / trim zone.",
      "The box high and low are validation / invalidation levels. This overlay does not change price autoscaling.",
      "Among all the indicators, the Volatility Hole matters most. The other panels provide supporting context.",
    ],
    note: "Community BB/KC/ATR proxy of Homily's proprietary Volatility Hole. Drawn only when the price sits inside the candle scale.",
  },
  fullSuite: {
    id: "fullSuite",
    title: "Turn on full suite",
    subtitle: "Volatility Hole is the #1 Primary Signal",
    placement: "Indicator menu",
    params: "All 9 tools",
    summary:
      "Turns the master switch on and enables Volatility Hole, MACD, 3-Set RSI, whale bars, Technical Expert, ribbons, 4-color candles, chip distribution, and momentum bars together.",
    legend: [
      { color: HOMILY_SQUEEZE_LINE, label: "Volatility Hole — #1 Primary Signal" },
      { color: HOMILY_BBE_RED, label: "Main-chart ribbon / candles" },
      { color: HOMILY_CHIP, label: "Chip rail" },
      { color: HOMILY_MACD_DEA, label: "Lower-pane studies" },
    ],
    signals: [
      "Use this when you want the whole Homily layout in one click.",
      "Read the Volatility Hole first; the other panes are secondary context.",
      "Reset to defaults turns every Homily tool back off.",
    ],
    note: "Does not change SMA, Ichimoku, or other existing chart defaults.",
  },
};

export function homilyHelpEntry(id: HomilyHelpId): HomilyHelpEntry {
  return HOMILY_HELP[id];
}
