import { HOMILY_HELP, type HomilyHelpId } from "@/lib/charts/homily/homilyHelp";

export const CHART_HELP_IDS = [
  "modeSwitcher",
  "modeStandard",
  "modeHomily",
  "modeMarketsurge",
  "ma",
  "ichimoku",
  "bb",
  "bmsb",
  "vwap",
  "volume",
  "profile",
  "book",
  "costBasis",
  "extendedLine",
  "patterns",
  "msStats",
  "msAtr",
  "msOffHigh",
  "msVolVsAvg",
  "msRs",
  "msRsBadge",
  "msEarnings",
  "msEpsDue",
  "msVolume",
  "msVolSma",
  "msSwings",
  "msPivot",
  "msBuyZone",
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

export type ChartHelpId = (typeof CHART_HELP_IDS)[number];

export type ChartHelpSwatch = {
  color: string;
  label: string;
};

export type ChartHelpEntry = {
  id: ChartHelpId;
  title: string;
  placement: string;
  params: string;
  what: string;
  how: string[];
  practice: string[];
  legend: ChartHelpSwatch[];
  note?: string;
  subtitle?: string;
};

const HOMILY_PRACTICE: Record<HomilyHelpId, string[]> = {
  suite: [
    "Read the Volatility Hole first. Ribbons, candles, momentum bars, and the lower panes are secondary context.",
    "Keep the 20D/50D/200D averages visible so Homily signals stay anchored to the Paper Gains baseline.",
  ],
  macd: [
    "Treat a fast/slow cross and curl as a momentum cue, then confirm it against the Volatility Hole.",
    "MACD below zero is usually bearish; above zero is usually bullish. Secondary context — weigh Volatility Hole first.",
  ],
  rsi: [
    "Compare prior lows across RSI 6, 12, and 24. All three curling up together is the bullish turn.",
    "20–30 is oversold and 80–95+ is overbought. Secondary context — weigh Volatility Hole first.",
  ],
  mcdx: [
    "Read whale red bars against the 25 / 50 / 75 / 90 guides, and wait for retail green bars to fade on a clean run.",
    "Yellow daily-trader bars are noise. Secondary context — weigh Volatility Hole first.",
  ],
  mcdxMode: [
    "Stay in RSI mode on names with thin or missing float data.",
    "Use CYQ mode after a long base when you want to see whether chips have moved into profit.",
  ],
  te: [
    "Red bars are bullish sentiment and green bars are bearish sentiment. Purple is the mid-term uptrend line; green is the mid-term downtrend line.",
    "Secondary context — weigh Volatility Hole first.",
  ],
  bbe: [
    "A red ribbon is the mid-term uptrend; a blue ribbon is the mid-term downtrend.",
    "A red or blue ribbon can still print both red and yellow short-term candles. Weigh Volatility Hole and momentum bars first.",
  ],
  gcand: [
    "Red is a bullish shift, yellow is a bearish shift, dark blue means the uptrend continues, light blue means the downtrend continues.",
    "Secondary context — weigh Volatility Hole first.",
  ],
  cyq: [
    "A tall chip bulge under price is a candidate support shelf; a bulge overhead is supply.",
    "Profit % near 100 at a high means most estimated holders are in profit and can sell into strength.",
  ],
  hvn: [
    "Price above a blue momentum bar is gaining momentum; price below it is losing momentum.",
    "Bars outside the current candle scale stay hidden and do not widen the price axis.",
  ],
  squeeze: [
    "The Volatility Hole is the #1 primary buy/sell signal. Read it before ribbons, candles, or the lower panes.",
    "A hole on a falling blue ribbon is a possible bottoming zone. The box high and low are validation levels and do not change autoscale.",
  ],
  fullSuite: [
    "Use the full suite when you want every Homily pane at once, then hide the tools you do not need.",
    "Reset to defaults if the lower panes start crowding the price chart.",
  ],
};

function fromHomily(id: HomilyHelpId): ChartHelpEntry {
  const entry = HOMILY_HELP[id];
  return {
    id,
    title: entry.title,
    placement: entry.placement,
    params: entry.params,
    what: entry.summary,
    how: entry.signals,
    practice: HOMILY_PRACTICE[id],
    legend: entry.legend,
    note: entry.note,
    subtitle: entry.subtitle,
  };
}

export const CHART_HELP: Record<ChartHelpId, ChartHelpEntry> = {
  modeSwitcher: {
    id: "modeSwitcher",
    title: "Chart view",
    placement: "Chart toolbar",
    params: "Standard · Homily / Singapore · MarketSurge / IBD",
    what: "Switches the Paper Gains chart between the clean daily baseline, the Homily / Singapore indicator suite, and an IBD MarketSurge-style daily layout.",
    how: [
      "Standard keeps the 20D/50D/200D averages and the usual Paper Gains tools.",
      "Homily / Singapore turns on the Homily overlays and lower panes. Volatility Hole is the #1 primary signal. Sub-toggles stay available for fine-tuning.",
      "MarketSurge / IBD adds relative strength, earnings marks, IBD-style volume, swing labels, and an optional +5% buy zone.",
    ],
    practice: [
      "Use Standard for a quiet read of trend and your own drawings.",
      "Use Homily when you want the Volatility Hole first, then chip, ribbon, and momentum context from the Singapore-style suite.",
      "Use MarketSurge when you are judging a breakout: RS line, volume versus the 50-day average, pivot, and earnings timing.",
    ],
    legend: [
      { color: "#E4E4E7", label: "Standard baseline" },
      { color: "#E53935", label: "Homily / Singapore" },
      { color: "#60A5FA", label: "MarketSurge / IBD" },
    ],
  },
  modeStandard: {
    id: "modeStandard",
    title: "Standard",
    placement: "Main chart",
    params: "20D / 50D / 200D SMAs",
    what: "The default Paper Gains daily view: candles, the moving-average ribbon, and the baseline chart tools.",
    how: [
      "The 20D average tracks the short swing, the 50D the intermediate trend, and the 200D the long-term trend.",
      "Ichimoku, volume, and other legend tools stay available if you turn them on.",
    ],
    practice: [
      "Start here when you want a clean chart before adding Homily or MarketSurge studies.",
      "A pullback that holds the 50D in an uptrend is a different setup from a bounce under a falling 200D.",
    ],
    legend: [
      { color: "#E4E4E7", label: "20D SMA" },
      { color: "#9BB6E8", label: "50D SMA" },
      { color: "#E3A3A8", label: "200D SMA" },
    ],
  },
  modeHomily: {
    id: "modeHomily",
    title: "Homily / Singapore",
    subtitle: "Volatility Hole is the #1 Primary Signal",
    placement: "Main chart + lower panes",
    params: "Volatility Hole · ribbons · candles · momentum bars · TE · whales · MACD · 3-Set RSI",
    what: "Activates the Homily / Singapore suite. Volatility Hole is the #1 primary buy/sell signal. Panel 1 also shows 4-color candles, mid-term ribbons, and blue momentum bars. Lower panes are Technical Expert, whale accumulation, MACD, and 3-Set RSI (6/12/24).",
    how: [
      "Read the Volatility Hole first. Every other panel is secondary supporting context.",
      "Open the Homily legend row to turn individual tools on or off. Each pane header has a clickable ? guide.",
      "Among all the indicators, the Volatility Hole matters most. The other panels provide supporting context.",
    ],
    practice: [
      "Weigh Volatility Hole and momentum bars before treating a ribbon color or a single candle as a buy or sell.",
      "Hide panes you are not using so the price chart stays readable.",
    ],
    legend: [
      { color: "#F4F4F5", label: "Volatility Hole — #1 Primary Signal" },
      { color: "#E53935", label: "Red ribbon / whale bars" },
      { color: "#3B82F6", label: "Blue ribbon / momentum bars" },
      { color: "#FACC15", label: "Chip histogram / daily traders" },
    ],
  },
  modeMarketsurge: {
    id: "modeMarketsurge",
    title: "MarketSurge / IBD",
    placement: "Main chart + volume",
    params: "Daily OHLCV + SPY + earnings",
    what: "An IBD MarketSurge-inspired daily layout: header stats, Ticker/SPY relative strength, earnings marks, up/down volume with a 50-day average, swing labels, and an optional +5% buy zone.",
    how: [
      "Open MarketSurge settings to hide any overlay you do not want.",
      "The RS line uses its own overlay scale so it cannot stretch the price axis.",
    ],
    practice: [
      "Look for RS leading price, a pivot breakout on volume above the 50-day average, and room inside the +5% buy zone.",
      "Skip chase entries once price is extended well beyond that buy zone.",
    ],
    legend: [
      { color: "#60A5FA", label: "RS line / buy zone" },
      { color: "#3B82F6", label: "Up volume" },
      { color: "#F472B6", label: "Down volume" },
    ],
  },
  ma: {
    id: "ma",
    title: "MA ribbon",
    placement: "Main chart overlay",
    params: "20D / 50D / 200D default",
    what: "Simple or exponential moving averages of price. The Paper Gains default is the 20-day, 50-day, and 200-day SMA set.",
    how: [
      "Price above a rising average is constructive; a close back through the 50D is a common trend check.",
      "The hidden 200-week line is available from the ribbon settings.",
    ],
    practice: [
      "Use the 20D for swing timing and the 50D as the line in the sand for intermediate trend.",
      "A stock holding the 50D on light volume is healthier than one knifing through it on heavy selling.",
    ],
    legend: [
      { color: "#E4E4E7", label: "20D" },
      { color: "#9BB6E8", label: "50D" },
      { color: "#E3A3A8", label: "200D" },
    ],
  },
  ichimoku: {
    id: "ichimoku",
    title: "Ichimoku",
    placement: "Main chart overlay",
    params: "9 / 26 / 52",
    what: "Conversion, base, lagging span, and the cloud. The cloud is the area between leading spans A and B.",
    how: [
      "Price above the cloud is a bullish backdrop; inside the cloud is a transition.",
      "A conversion/base cross is a timing cue, not a complete system by itself.",
    ],
    practice: [
      "Use the cloud as context for Homily or MarketSurge signals rather than as a lone trigger.",
      "A breakout that also clears the cloud has less overhead from that overlay.",
    ],
    legend: [
      { color: "#2962FF", label: "Conversion" },
      { color: "#E53935", label: "Base" },
      { color: "#A5D6A7", label: "Cloud" },
    ],
  },
  bb: {
    id: "bb",
    title: "Bollinger Bands",
    placement: "Main chart overlay",
    params: "20 × 2",
    what: "A 20-bar average with bands two standard deviations away. Width expands when volatility rises.",
    how: [
      "A tag of the upper band in an uptrend is strength more often than an automatic sell.",
      "A squeeze of the bands often precedes a larger move.",
    ],
    practice: [
      "Use band width as a volatility read next to 21D ATR %.",
      "Do not fade a strong trend solely because price rides the upper band.",
    ],
    legend: [{ color: "#FFC107", label: "Bands and basis" }],
  },
  bmsb: {
    id: "bmsb",
    title: "Bull market support",
    placement: "Main chart overlay",
    params: "Weekly 20 SMA / 21 EMA",
    what: "The weekly 20-week SMA and 21-week EMA band, a common bull-market support zone.",
    how: [
      "In a bull trend, pullbacks that hold this band are constructive.",
      "A weekly close through the band is a warning that the larger trend is under pressure.",
    ],
    practice: [
      "Use it on daily charts as higher-timeframe context, not as an intraday trigger.",
      "Combine a hold of the band with RS and volume before treating a dip as a buy.",
    ],
    legend: [
      { color: "#FFB300", label: "Weekly SMA" },
      { color: "#00E676", label: "Weekly EMA" },
    ],
  },
  vwap: {
    id: "vwap",
    title: "VWAP session",
    placement: "Main chart overlay",
    params: "Regular session",
    what: "Volume-weighted average price for the current session. On daily charts it needs intraday bars.",
    how: [
      "Price above VWAP means the session is trading richer than the volume-weighted average.",
      "On daily charts the legend shows the latest session VWAP when 5-minute bars are available.",
    ],
    practice: [
      "Use VWAP for session timing, not for weekly position sizing.",
      "A reclaim of VWAP after a morning flush is a common intraday tell.",
    ],
    legend: [{ color: "#FFEB3B", label: "Session VWAP" }],
  },
  volume: {
    id: "volume",
    title: "Up/down volume",
    placement: "Volume pane",
    params: "Close vs open",
    what: "Histogram of shares traded. Standard mode colors a bar up when the close is at or above the open.",
    how: [
      "Taller bars mean more shares changed hands.",
      "Up bars use the up color; down bars use the down color.",
    ],
    practice: [
      "A breakout on quiet volume is less convincing than one on expanding volume.",
      "Switch to MarketSurge when you want IBD-style prior-close coloring and the 50-day volume average.",
    ],
    legend: [
      { color: "#089981", label: "Up volume" },
      { color: "#F23645", label: "Down volume" },
    ],
  },
  profile: {
    id: "profile",
    title: "Volume profile",
    placement: "Main chart overlay",
    params: "Visible range",
    what: "A histogram of volume by price over the visible window, split into up and down volume.",
    how: [
      "A thick node is a price where a lot of shares traded.",
      "Opacity is adjustable so the candles stay readable.",
    ],
    practice: [
      "Treat high-volume nodes as magnets or shelves, then watch the next test.",
      "Keep opacity moderate so swing labels and candles stay visible.",
    ],
    legend: [
      { color: "#089981", label: "Up profile" },
      { color: "#F23645", label: "Down profile" },
    ],
  },
  book: {
    id: "book",
    title: "Option strikes",
    placement: "Main chart overlay",
    params: "Open book",
    what: "Horizontal marks at open option strikes for this underlying, plus expiry guides.",
    how: [
      "Call and put strikes use different colors.",
      "Expiry guides are dashed verticals, not trade signals.",
    ],
    practice: [
      "Use strike marks to see where listed risk sits relative to price.",
      "This chart is information only and never places or changes an order.",
    ],
    legend: [
      { color: "#26C6DA", label: "Call strike" },
      { color: "#CE93D8", label: "Put strike" },
    ],
  },
  costBasis: {
    id: "costBasis",
    title: "Cost basis line",
    placement: "Main chart overlay",
    params: "Share-weighted average",
    what: "A horizontal line at the share-weighted average cost of the open stock position.",
    how: [
      "The line draws only when that price sits inside the current candle scale.",
      "A far-away cost basis stays off-screen and does not widen the axis.",
    ],
    practice: [
      "Use it to see whether the open stock is above or below average cost.",
      "It is a book reference, not a pivot or a stop.",
    ],
    legend: [{ color: "#089981", label: "Average cost" }],
  },
  patterns: {
    id: "patterns",
    title: "Chart patterns",
    placement: "Main chart overlay",
    params: "Daily (D) and Weekly (W) only",
    what: "Finds Cup & Handle, Head & Shoulders, Inverse Head & Shoulders, Double Top, Double Bottom, Ascending Triangle, Descending Triangle, Symmetrical Triangle / VCP Coil, Bull Flag, Bear Flag, and Flat Base on Daily (D) and Weekly (W) charts only. Hover a drawn pattern for the live levels.",
    how: [
      "Forming means price is approaching the breakout and has not closed through it yet. Triggered means a candle has closed beyond the neckline, rim, triangle boundary, flag channel, or box edge.",
      "A candle closing past the yellow dashed neckline, rim, or breakout line confirms the breakout: above that line for bullish patterns, below it for bearish patterns. A symmetrical triangle or flat base stays neutral until that close. That close is what flips Forming to Triggered.",
      "Breakout / Neckline is the dashed trigger line. Inv is the invalidation level where the pattern fails. Target is the measured-move projection, equal to the pattern height.",
      "The overlay stays off until you turn Patterns on. At most two high-confidence structures appear, and the lines never widen the price scale.",
    ],
    practice: [
      "Acting before the neckline breaks is anticipating a Forming setup. Standard confirmation waits for a close past the neckline, or a retest of it afterward.",
      "If price hits Inv, the setup has failed. Historical examples stay on the chart, muted, so you can study them. A fresh trigger in the last few bars raises a new-signal alert.",
    ],
    legend: [
      { color: "#C4B5FD", label: "Pattern contour" },
      { color: "#FBBF24", label: "Breakout / Neckline" },
      { color: "#FCA5A5", label: "Inv — invalidation" },
      { color: "#34D399", label: "Target — measured move, off autoscale" },
    ],
    note: "Hover the Patterns row for this guide, then hover a badge or neckline on the chart for that formation's live explanation.",
  },
  extendedLine: {
    id: "extendedLine",
    title: "Extended-hours line",
    placement: "Main chart overlay",
    params: "Premarket / after hours",
    what: "Marks the latest extended-hours print when that session is active. Daily, weekly, and monthly charts show it whenever the print is valid. Intraday charts show it when Ext is off.",
    how: [
      "The line appears only when the extended price sits inside the candle scale.",
      "Regular-session candles stay the main price series.",
    ],
    practice: [
      "Use it as a heads-up that the overnight print has moved, then wait for the regular session.",
      "Do not treat a thin extended print as a confirmed breakout.",
    ],
    legend: [{ color: "#E4E4E7", label: "Extended print" }],
  },
  msStats: {
    id: "msStats",
    title: "MarketSurge stats",
    placement: "Header strip",
    params: "21D ATR % · % Off 52W High · Vol vs 50D",
    what: "Three daily tape stats computed from OHLCV: 21-day ATR as a percent of price, distance below the 52-week high, and volume versus the 50-day average.",
    how: [
      "21D ATR % is Wilder ATR(21) divided by the latest close.",
      "% Off 52W High uses the highest high of the last 252 sessions.",
      "Vol vs 50D Avg % is latest volume divided by the 50-day average, minus 1.",
    ],
    practice: [
      "Use 21D ATR % for risk and options sizing: a 4% ATR name needs a wider stop than a 1.5% ATR name.",
      "A stock 2% off its high is a different setup from one 25% off its high.",
      "Breakout volume well above the 50-day average is the confirmation IBD looks for.",
    ],
    legend: [
      { color: "#E4E4E7", label: "21D ATR %" },
      { color: "#FBBF24", label: "% Off 52W High" },
      { color: "#60A5FA", label: "Vol vs 50D Avg %" },
    ],
  },
  msAtr: {
    id: "msAtr",
    title: "21D ATR %",
    placement: "Header strip",
    params: "Wilder ATR(21) / close",
    what: "Average true range over 21 sessions, shown as a percent of the latest close.",
    how: [
      "A higher reading means the stock typically travels more each day.",
      "The figure updates from the daily candles on the chart.",
    ],
    practice: [
      "Size risk from ATR, not from a fixed dollar stop copied across every ticker.",
      "Options sellers often want enough ATR to collect premium without sitting in a dead tape.",
    ],
    legend: [{ color: "#E4E4E7", label: "21D ATR %" }],
  },
  msOffHigh: {
    id: "msOffHigh",
    title: "% Off 52W High",
    placement: "Header strip",
    params: "252-session high",
    what: "How far the latest close sits below the highest high of the past 52 weeks.",
    how: [
      "0% means the close is at the 52-week high.",
      "A larger percent means more overhead supply between price and that high.",
    ],
    practice: [
      "Leaders often set up within about 15% of the high; deep discounts need a different thesis.",
      "A fresh high with RS confirmation is stronger than a bounce still far below the high.",
    ],
    legend: [{ color: "#FBBF24", label: "% Off 52W High" }],
  },
  msVolVsAvg: {
    id: "msVolVsAvg",
    title: "Vol vs 50D Avg %",
    placement: "Header strip",
    params: "Latest volume / 50D SMA",
    what: "Latest volume compared with the 50-day average volume, in percent above or below that average.",
    how: [
      "0% means volume equals the 50-day average.",
      "+40% means volume is 40% above average.",
    ],
    practice: [
      "A pivot breakout on volume 40% or more above average is the classic confirmation.",
      "A breakout on below-average volume is more likely to fail or stall.",
    ],
    legend: [{ color: "#60A5FA", label: "Vol vs 50D Avg %" }],
  },
  msRs: {
    id: "msRs",
    title: "Relative Strength line",
    placement: "Price pane overlay",
    params: "Ticker close / SPY close",
    what: "A secondary line of the stock's close divided by SPY's close. It uses an independent overlay scale so it never distorts the price axis.",
    how: [
      "A rising RS line means the stock is outperforming SPY.",
      "The line is hidden on SPY itself and when SPY candles are unavailable.",
    ],
    practice: [
      "RS leading price — the line making a new high before the stock does — is a classic IBD tell.",
      "A breakout with a lagging RS line is lower quality than one with RS already at highs.",
    ],
    legend: [{ color: "#60A5FA", label: "Ticker / SPY" }],
    note: "Off-screen price levels stay off-screen. The RS overlay cannot change candle autoscale.",
  },
  msRsBadge: {
    id: "msRsBadge",
    title: "RS 3M / 6M / 12M",
    placement: "Header badge",
    params: "63 / 126 / 252 sessions",
    what: "Compact relative-strength badges: the stock's return minus SPY's return, plus the ratio of those growth factors, over 3, 6, and 12 months.",
    how: [
      "A positive excess return means the stock beat SPY over that window.",
      "A ratio above 1 means the stock's growth factor exceeded SPY's.",
    ],
    practice: [
      "Prefer names whose 3M and 6M RS are both positive when hunting breakouts.",
      "A strong 12M figure with a fading 3M figure can mean leadership is cooling.",
    ],
    legend: [{ color: "#60A5FA", label: "Excess return vs SPY" }],
  },
  msEarnings: {
    id: "msEarnings",
    title: "Earnings markers",
    placement: "Bottom of the price pane",
    params: "Historical report dates",
    what: "Up-arrows labeled EPS on dates when the company reported earnings, taken from the local earnings calendar.",
    how: [
      "Each arrow sits on the session of the stored earnings date.",
      "ETFs, indices, and names with no stored dates omit the markers.",
    ],
    practice: [
      "Note how price and volume behaved after prior reports before holding through the next one.",
      "A gap through a pivot on earnings still needs follow-through volume.",
    ],
    legend: [{ color: "#FBBF24", label: "↑ EPS" }],
  },
  msEpsDue: {
    id: "msEpsDue",
    title: "EPS Due countdown",
    placement: "Right edge of the price pane",
    params: "Next stored earnings date",
    what: "Days remaining until the next stored earnings date for this ticker.",
    how: [
      "The badge reads EPS Due: X days.",
      "It hides when no upcoming date is stored.",
    ],
    practice: [
      "Know the countdown before adding risk. Many traders reduce size into a report.",
      "A breakout two days before earnings is a different trade from one with six quiet weeks ahead.",
    ],
    legend: [{ color: "#FBBF24", label: "EPS Due badge" }],
  },
  msVolume: {
    id: "msVolume",
    title: "MarketSurge volume",
    placement: "Volume pane",
    params: "Close vs prior close",
    what: "IBD-style volume bars: blue when the close is at or above the prior close, pink/red when the close is lower.",
    how: [
      "The first bar uses close versus open when there is no prior close.",
      "Bar height is still shares traded.",
    ],
    practice: [
      "A cluster of blue bars on the right side of a base shows demand.",
      "Heavy pink volume on a break of the 50D is distribution until proven otherwise.",
    ],
    legend: [
      { color: "#3B82F6", label: "Up day volume" },
      { color: "#F472B6", label: "Down day volume" },
    ],
  },
  msVolSma: {
    id: "msVolSma",
    title: "50-day average volume",
    placement: "Volume pane",
    params: "SMA 50 of volume",
    what: "A line of the 50-day simple average of volume, overlaid on the volume bars.",
    how: [
      "Bars that poke well above the line are above-average activity.",
      "The line starts once 50 daily volume prints exist.",
    ],
    practice: [
      "Confirm breakouts with bars clearly above this line.",
      "Quiet volume under the line during a tight pause can be constructive if price holds the pivot area.",
    ],
    legend: [{ color: "#FBBF24", label: "50D volume SMA" }],
  },
  msSwings: {
    id: "msSwings",
    title: "Swing high / low labels",
    placement: "Price pane",
    params: "5-bar local pivots",
    what: "Price labels on major local swing highs and lows. Nearby labels are thinned so they do not overlap.",
    how: [
      "A swing high is a high that is the highest of the surrounding lookback.",
      "Labels outside the current price scale stay hidden and do not widen autoscale.",
    ],
    practice: [
      "Use the last swing high as context for a pivot, and the last swing low as a candidate floor.",
      "A higher swing low after a base is healthier than a lower low into the pivot.",
    ],
    legend: [
      { color: "#E4E4E7", label: "Swing high label" },
      { color: "#A1A1AA", label: "Swing low label" },
    ],
  },
  msPivot: {
    id: "msPivot",
    title: "Pivot line",
    placement: "Price pane",
    params: "Active swing-high pivot",
    what: "A horizontal line at the active pivot, taken from the most recent relevant swing high.",
    how: [
      "The line draws only when the pivot sits inside the current candle scale.",
      "Turn it off from MarketSurge settings if you only want swing labels.",
    ],
    practice: [
      "The classic buy is a move through the pivot, not a chase far above it.",
      "A failed break back under the pivot is a warning to stand aside.",
    ],
    legend: [{ color: "#93C5FD", label: "Pivot" }],
    note: "The pivot line does not change price autoscale.",
  },
  msBuyZone: {
    id: "msBuyZone",
    title: "+5% buy zone",
    placement: "Price pane",
    params: "Pivot to pivot × 1.05",
    what: "A translucent light-blue band from the pivot up through 5% above the pivot. That is the IBD-style buy zone.",
    how: [
      "The band is painted on the canvas from the price coordinates.",
      "If the zone is outside the candle scale, it stays hidden and does not stretch the axis.",
    ],
    practice: [
      "Buy-zone discipline means acting inside that 5% band after a proper pivot break, not chasing an extended move.",
      "Once price is well above the zone, wait for a new base or a constructive pullback.",
    ],
    legend: [{ color: "rgba(147, 197, 253, 0.35)", label: "+5% buy zone" }],
  },
  suite: fromHomily("suite"),
  macd: fromHomily("macd"),
  rsi: fromHomily("rsi"),
  mcdx: fromHomily("mcdx"),
  mcdxMode: fromHomily("mcdxMode"),
  te: fromHomily("te"),
  bbe: fromHomily("bbe"),
  gcand: fromHomily("gcand"),
  cyq: fromHomily("cyq"),
  hvn: fromHomily("hvn"),
  squeeze: fromHomily("squeeze"),
  fullSuite: fromHomily("fullSuite"),
};

export function chartHelpEntry(id: ChartHelpId): ChartHelpEntry {
  return CHART_HELP[id];
}

export function isChartHelpId(value: string): value is ChartHelpId {
  return (CHART_HELP_IDS as readonly string[]).includes(value);
}
