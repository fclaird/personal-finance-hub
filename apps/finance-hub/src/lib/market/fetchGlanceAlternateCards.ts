import { yieldEventLoop } from "@/lib/eventLoopDiag";
import { buildCashIndexGlanceCard } from "@/lib/market/cashIndexGlanceCard";
import { buildFuturesGlanceCard } from "@/lib/market/futuresGlanceCard";
import type { GlanceTimedGrid } from "@/lib/market/glanceSessionGrid";
import type { RegionalMarketInstrument } from "@/lib/market/regionalMarketInstruments";
import {
  REGIONAL_MARKET_INSTRUMENTS,
  RUSSELL_EMINI_INSTRUMENT,
  WTI_CRUDE_INSTRUMENT,
} from "@/lib/market/regionalMarketInstruments";
import {
  buildSymbolGlanceCard,
  RUSSELL_2000_INDEX,
  type UsMarketIndexCard,
} from "@/lib/market/usMarketIndices";

const NIKKEI_225_INSTRUMENT =
  REGIONAL_MARKET_INSTRUMENTS.find((def) => def.id === "jp-n225") ??
  ({
    id: "jp-n225",
    region: "jp",
    label: "Nikkei 225",
    yahooSymbol: "^N225",
  } satisfies RegionalMarketInstrument);

const GOLD_INSTRUMENT: RegionalMarketInstrument = {
  id: "gold",
  region: "us",
  label: "Gold",
  yahooSymbol: "GC=F",
  stooqSymbol: "gc.f",
  includePrePost: true,
};

const FTSE_100_INSTRUMENT: RegionalMarketInstrument = {
  id: "ftse100",
  region: "uk",
  label: "FTSE 100",
  yahooSymbol: "^FTSE",
};

export async function fetchGlanceAlternateCards(
  now: Date = new Date(),
  grid?: GlanceTimedGrid,
): Promise<UsMarketIndexCard[]> {
  const russell2000 = await buildSymbolGlanceCard(RUSSELL_2000_INDEX, now, grid);
  await yieldEventLoop();
  const gold = await buildFuturesGlanceCard(GOLD_INSTRUMENT, now);
  await yieldEventLoop();
  const bitcoin = { ...(await buildSymbolGlanceCard({ id: "bitcoin", label: "Bitcoin", symbol: "BTC-USD" }, now, grid)), tradableOpen: true };
  await yieldEventLoop();
  const ethereum = {
    ...(await buildSymbolGlanceCard({ id: "ethereum", label: "Ethereum", symbol: "ETH-USD" }, now, grid)),
    tradableOpen: true,
  };
  await yieldEventLoop();
  const vix = await buildSymbolGlanceCard({ id: "vix", label: "VIX", symbol: "^VIX" }, now, grid);
  await yieldEventLoop();
  const wtiCrude = await buildFuturesGlanceCard(WTI_CRUDE_INSTRUMENT, now);
  await yieldEventLoop();
  const nikkei225 = await buildCashIndexGlanceCard(NIKKEI_225_INSTRUMENT, now);
  await yieldEventLoop();
  const ftse100 = await buildCashIndexGlanceCard(FTSE_100_INSTRUMENT, now);
  await yieldEventLoop();
  const russellEmini = await buildFuturesGlanceCard(RUSSELL_EMINI_INSTRUMENT, now);
  await yieldEventLoop();
  return [russell2000, gold, bitcoin, ethereum, vix, wtiCrude, nikkei225, ftse100, russellEmini];
}
