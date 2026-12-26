import { LIGHTER, toInt, type PerpMarket, type PerpPlan } from "./perps";

type RawMarket = {
  symbol: string;
  market_id: number;
  size_decimals: number;
  price_decimals: number;
  min_base_amount: string;
  min_quote_amount: string;
  last_trade_price: number;
  min_initial_margin_fraction: number;
  status: string;
};

let marketCache: { at: number; markets: PerpMarket[] } | null = null;

export async function perpMarkets(): Promise<PerpMarket[]> {
  if (marketCache && Date.now() - marketCache.at < 15_000) return marketCache.markets;
  const res = await fetch(`${LIGHTER.api}/api/v1/orderBookDetails`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Lighter markets unavailable (${res.status})`);
  const raw = ((await res.json()) as { order_book_details?: RawMarket[] }).order_book_details ?? [];
  const markets = raw
    .filter((m) => m.status === "active")
    .map((m) => ({
      symbol: m.symbol.toUpperCase(),
      marketId: m.market_id,
      sizeDecimals: m.size_decimals,
      priceDecimals: m.price_decimals,
      minBase: Number(m.min_base_amount),
      minQuote: Number(m.min_quote_amount),
      lastPrice: Number(m.last_trade_price),
      maxLeverage: Math.floor(10_000 / Math.max(1, m.min_initial_margin_fraction)),
    }));
  marketCache = { at: Date.now(), markets };
  return markets;
}

type Position = { market_id: number; sign: number; position: string; avg_entry_price: string; liquidation_price: string };

/** The wallet's Lighter account, if it has one (created by the first USDG deposit). */
export async function lighterAccount(l1: string) {
  const r = await fetch(`${LIGHTER.api}/api/v1/accountsByL1Address?l1_address=${l1}`, { cache: "no-store" });
  const j = (await r.json()) as { sub_accounts?: { index: number; collateral: string; account_type: number }[] };
  const main = j.sub_accounts?.find((a) => a.account_type === 0) ?? j.sub_accounts?.[0];
  if (!main) return null;
  const d = await fetch(`${LIGHTER.api}/api/v1/account?by=index&value=${main.index}`, { cache: "no-store" });
  const acct = ((await d.json()) as { accounts?: { collateral: string; positions?: Position[] }[] }).accounts?.[0];
  return {
    index: main.index,
    collateral: Number(acct?.collateral ?? main.collateral ?? 0),
    positions: (acct?.positions ?? []).filter((p) => Number(p.position) !== 0),
  };
}

const roundDown = (v: number, decimals: number) => Math.floor(v * 10 ** decimals) / 10 ** decimals;

export async function planPerp(p: {
  wallet: string;
  action: "open" | "close";
  market: string;
  side?: "long" | "short";
  leverage?: number;
  marginUsd?: number;
}): Promise<PerpPlan | { error: string }> {
  const symbol = p.market.toUpperCase().replace(/[-/ ]?(USD[CT]?|PERP)$/, "");
  const market = (await perpMarkets()).find((m) => m.symbol === symbol);
  if (!market) return { error: `Lighter has no ${symbol} perpetual. Try BTC, ETH, SOL, NVDA or TSLA.` };
  const account = await lighterAccount(p.wallet).catch(() => null);
  const warnings = ["Leveraged position — it can be liquidated. Not investment advice."];

  if (p.action === "close") {
    const pos = account?.positions.find((x) => x.market_id === market.marketId);
    if (!account || !pos) return { error: `You have no open ${symbol} position on Lighter.` };
    const size = Math.abs(Number(pos.position));
    const side = pos.sign > 0 ? "long" : "short";
    // Closing a long sells (worst price below market); closing a short buys (worst price above).
    const worstPrice = market.lastPrice * (side === "long" ? 1 - LIGHTER.slippage : 1 + LIGHTER.slippage);
    return {
      action: "close", market, side, leverage: 0, marginUsd: 0,
      notionalUsd: size * market.lastPrice,
      size: size.toFixed(market.sizeDecimals),
      sizeInt: toInt(size, market.sizeDecimals),
      worstPrice, worstPriceInt: toInt(worstPrice, market.priceDecimals),
      account: { index: account.index, collateral: account.collateral },
      depositUsdg: 0, warnings: [],
    };
  }

  const side = p.side ?? "long";
  const leverage = p.leverage ?? 1;
  const margin = p.marginUsd ?? 0;
  if (!(margin > 0)) return { error: "How much margin in USD? e.g. “open BTC 5x with $20 margin”." };
  if (!(leverage >= 1)) return { error: "Leverage must be at least 1x." };
  if (leverage > market.maxLeverage) return { error: `${symbol} allows up to ${market.maxLeverage}x on Lighter.` };

  const notional = margin * leverage;
  if (notional < market.minQuote) return { error: `Minimum ${symbol} order is $${market.minQuote} of position (margin × leverage).` };
  const size = roundDown(notional / market.lastPrice, market.sizeDecimals);
  if (size < market.minBase) return { error: `That's below ${symbol}'s minimum size of ${market.minBase}.` };

  const worstPrice = market.lastPrice * (side === "long" ? 1 + LIGHTER.slippage : 1 - LIGHTER.slippage);
  const collateral = account?.collateral ?? 0;
  // Keep a 5% buffer above the initial margin for fees; Lighter's minimum deposit is 1 USDG.
  const shortfall = margin * 1.05 - collateral;
  const depositUsdg = shortfall > 0 ? Math.max(LIGHTER.minDepositUsdg, Math.ceil(shortfall * 100) / 100) : 0;
  if (depositUsdg > 0) warnings.push(`Deposits ${depositUsdg} USDG from your wallet to Lighter as margin first.`);

  return {
    action: "open", market, side, leverage, marginUsd: margin,
    notionalUsd: size * market.lastPrice,
    size: size.toFixed(market.sizeDecimals),
    sizeInt: toInt(size, market.sizeDecimals),
    worstPrice, worstPriceInt: toInt(worstPrice, market.priceDecimals),
    account: { index: account?.index ?? null, collateral },
    depositUsdg, warnings,
  };
}
