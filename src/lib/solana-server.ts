import { isSolAddress, SOL_DECIMALS, SOL_MINT, type SolHolding, type SolPortfolio, type SolSwapPlan, type SolToken } from "./solana";

/**
 * Server-side Solana: Jupiter for token data, prices and swap routes; a Solana RPC (SOLANA_RPC_URL, default the
 * public mainnet endpoint) for balances and transaction status.
 */
// A free key from portal.jup.ag lifts the keyless endpoint's tight rate limit.
const JUP_KEY = process.env.JUPITER_API_KEY;
const JUP = process.env.JUPITER_API_URL || (JUP_KEY ? "https://api.jup.ag" : "https://lite-api.jup.ag");
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]; // SPL + Token-2022 (xStocks)

type JupToken = {
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  icon?: string;
  usdPrice?: number;
  liquidity?: number;
  holderCount?: number;
  isVerified?: boolean;
  tags?: string[];
  audit?: { mintAuthorityDisabled?: boolean; freezeAuthorityDisabled?: boolean; topHoldersPercentage?: number };
};

async function jup<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = { "content-type": "application/json", ...(JUP_KEY ? { "x-api-key": JUP_KEY } : {}), ...init?.headers };
  let res = await fetch(`${JUP}${path}`, { ...init, cache: "no-store", headers });
  // Rate limited: wait for the window to reset (Jupiter says when), then retry — at most twice, ~12s total.
  for (let attempt = 1; res.status === 429 && attempt <= 2; attempt++) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const waitMs = reset ? Math.min(Math.max(reset * 1000 - Date.now(), 300), 6000) : 1500 * attempt;
    await new Promise((r) => setTimeout(r, waitMs));
    res = await fetch(`${JUP}${path}`, { ...init, cache: "no-store", headers });
  }
  const json = (await res.json().catch(() => null)) as T & { error?: string };
  if (!res.ok || !json) throw new Error(`Jupiter: ${(json as { error?: string } | null)?.error ?? res.status}`);
  return json;
}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as { result?: T; error?: { message: string } } | null;
  if (!res.ok || !json || json.error) throw new Error(`Solana RPC: ${json?.error?.message ?? (json ? res.status : "unreadable response")}`);
  return json.result as T;
}

const toView = (t: JupToken): SolToken => ({ mint: t.id, symbol: t.symbol, name: t.name, decimals: t.decimals, icon: t.icon, verified: Boolean(t.isVerified) });

// Token search results change slowly; caching them saves most of Jupiter's request budget. Prices used for
// "$10 of X" come from here too, so keep it short.
const searchCache = new Map<string, { at: number; tokens: JupToken[] }>();
const SEARCH_TTL_MS = 2 * 60_000;

export async function searchSolTokens(query: string): Promise<JupToken[]> {
  let q = query.trim().replace(/^\$/, "");
  if (!q) return [];
  if (q.toUpperCase() === "SOL") q = SOL_MINT;
  const key = q.toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.tokens;
  const tokens = await jup<JupToken[]>(`/tokens/v2/search?query=${encodeURIComponent(q)}`);
  if (searchCache.size > 500) searchCache.clear();
  searchCache.set(key, { at: Date.now(), tokens });
  return tokens;
}

export type SolResolved = { ok: true; token: JupToken } | { ok: false; error: string; candidates?: SolToken[] };

/**
 * Picks the token a user means. A mint address is exact. A symbol must match exactly; if several tokens share
 * it, a single verified one wins — otherwise we ask, because copycat memecoins reuse popular tickers.
 */
export async function resolveSolToken(query: string): Promise<SolResolved> {
  const found = await searchSolTokens(query);
  if (isSolAddress(query.trim())) {
    const t = found.find((x) => x.id === query.trim());
    return t ? { ok: true, token: t } : { ok: false, error: `No Solana token with mint ${query}.` };
  }
  const sym = query.trim().replace(/^\$/, "").toLowerCase();
  const exact = found.filter((t) => t.symbol.toLowerCase() === sym);
  if (exact.length === 1) return { ok: true, token: exact[0] };
  const verified = exact.filter((t) => t.isVerified);
  if (verified.length === 1) return { ok: true, token: verified[0] };
  const list = (exact.length ? exact : found).slice(0, 6).map(toView);
  if (!list.length) return { ok: false, error: `No Solana token matching "${query}".` };
  return { ok: false, error: `"${query}" matches several Solana tokens. Ask the user which one (by mint), then retry with the mint.`, candidates: list };
}

/** Plain-language risk flags for a token the user is about to buy. */
function safetyWarnings(t: JupToken): string[] {
  if (t.id === SOL_MINT) return [];
  const w: string[] = [];
  if (!t.isVerified) w.push(`${t.symbol} isn't verified by Jupiter — double-check the mint (${t.id.slice(0, 6)}…${t.id.slice(-4)}).`);
  if ((t.liquidity ?? 0) < 50_000) w.push(`Low liquidity (about $${Math.round(t.liquidity ?? 0).toLocaleString("en-US")}): large orders move the price and may be hard to sell.`);
  // Regulated tokens (e.g. xStocks, stablecoins) keep these authorities by design; only flag them on memecoin-style tokens.
  if (!t.isVerified && t.audit?.mintAuthorityDisabled === false) w.push("The creator can still mint more of this token.");
  if (!t.isVerified && t.audit?.freezeAuthorityDisabled === false) w.push("The creator can freeze holders' tokens.");
  if (!t.isVerified && (t.audit?.topHoldersPercentage ?? 0) > 50) w.push(`Top holders own ${Math.round(t.audit!.topHoldersPercentage!)}% of the supply.`);
  return w;
}

const fmt = (raw: string | bigint, decimals: number) => {
  const s = BigInt(raw).toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "").slice(0, 8);
  return frac ? `${whole}.${frac}` : whole;
};

const toRaw = (amount: number, decimals: number) => BigInt(Math.floor(amount * 10 ** Math.min(decimals, 12))) * BigInt(10) ** BigInt(Math.max(0, decimals - 12));

export async function solBalanceRaw(wallet: string, mint: string): Promise<bigint> {
  if (mint === SOL_MINT) return BigInt((await rpc<{ value: number }>("getBalance", [wallet])).value);
  const r = await rpc<{ value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] }>(
    "getTokenAccountsByOwner",
    [wallet, { mint }, { encoding: "jsonParsed" }],
  );
  return r.value.reduce((sum, a) => sum + BigInt(a.account.data.parsed.info.tokenAmount.amount), BigInt(0));
}

export async function planSolSwap(p: {
  wallet: string;
  fromToken: string;
  toToken: string;
  amount?: string;
  amountUSD?: string;
  slippageBps?: number;
}): Promise<{ solPlan: SolSwapPlan } | { error: string; candidates?: SolToken[] }> {
  const [a, b] = await Promise.all([resolveSolToken(p.fromToken), resolveSolToken(p.toToken)]);
  if (!a.ok) return a;
  if (!b.ok) return b;
  const tIn = a.token;
  const tOut = b.token;
  if (tIn.id === tOut.id) return { error: "That's the same token on both sides." };

  let amountIn: number;
  if (p.amountUSD !== undefined) {
    const usd = Number(p.amountUSD);
    if (!(usd > 0)) return { error: "Enter a positive USD amount." };
    if (!tIn.usdPrice) return { error: `No current USD price for ${tIn.symbol}. Ask for an amount in ${tIn.symbol} instead.` };
    amountIn = usd / tIn.usdPrice;
  } else {
    amountIn = Number(p.amount);
    if (!(amountIn > 0)) return { error: "Enter a positive amount." };
  }
  const raw = toRaw(amountIn, tIn.decimals);
  if (raw <= BigInt(0)) return { error: "That amount is too small." };

  const slippageBps = p.slippageBps ?? 50;
  type Quote = { outAmount: string; otherAmountThreshold: string; priceImpactPct: string; swapUsdValue?: string; routePlan: { swapInfo: { label: string } }[] };
  let q: Quote;
  try {
    q = await jup<Quote>(`/swap/v1/quote?inputMint=${tIn.id}&outputMint=${tOut.id}&amount=${raw}&slippageBps=${slippageBps}`);
  } catch {
    return { error: `No Jupiter route for ${tIn.symbol} → ${tOut.symbol} right now.` };
  }

  const warnings = safetyWarnings(tOut);
  const impact = Number(q.priceImpactPct) * 100;
  if (impact > 3) warnings.push(`High price impact: ${impact.toFixed(2)}%.`);
  if (p.amountUSD !== undefined) warnings.push("USD value is estimated from a spot price and may change before execution.");
  try {
    const have = await solBalanceRaw(p.wallet, tIn.id);
    if (have < raw) warnings.push(`Insufficient ${tIn.symbol}: wallet has ${fmt(have, tIn.decimals)}, needs ${fmt(raw, tIn.decimals)}.`);
    if (tIn.id === SOL_MINT && have - raw < BigInt(5_000_000)) warnings.push("Leave about 0.005 SOL for network fees.");
  } catch {
    /* RPC hiccup — the wallet will catch it at signing time */
  }

  return {
    solPlan: {
      provider: "Jupiter",
      from: { ...toView(tIn), amount: fmt(raw, tIn.decimals) },
      to: { ...toView(tOut), amount: fmt(q.outAmount, tOut.decimals), minAmount: fmt(q.otherAmountThreshold, tOut.decimals) },
      priceImpactPct: impact,
      valueUsd: q.swapUsdValue ? Number(q.swapUsdValue) : null,
      route: [...new Set(q.routePlan.map((r) => r.swapInfo.label))].join(" → "),
      warnings,
      quote: q as unknown as Record<string, unknown>,
    },
  };
}

/** Jupiter builds the swap transaction for the user's wallet; the user signs and sends it. */
export async function buildSolSwapTx(quote: Record<string, unknown>, userPublicKey: string): Promise<string> {
  const r = await jup<{ swapTransaction?: string; error?: string }>("/swap/v1/swap", {
    method: "POST",
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: "high" } },
    }),
  });
  if (!r.swapTransaction) throw new Error(r.error ?? "Jupiter couldn't build the swap");
  return r.swapTransaction;
}

export async function solTxStatus(signature: string): Promise<"pending" | "confirmed" | "failed"> {
  const r = await rpc<{ value: ({ confirmationStatus?: string; err: unknown } | null)[] }>("getSignatureStatuses", [[signature], { searchTransactionHistory: false }]);
  const s = r.value[0];
  if (!s) return "pending";
  if (s.err) return "failed";
  return s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized" ? "confirmed" : "pending";
}

type ParsedAccount = { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } };

/** SOL plus every SPL / Token-2022 balance, valued at Jupiter prices. */
export async function getSolPortfolio(wallet: string): Promise<SolPortfolio> {
  if (!isSolAddress(wallet)) throw new Error("Invalid wallet");
  const [lamports, ...programs] = await Promise.all([
    rpc<{ value: number }>("getBalance", [wallet]),
    ...TOKEN_PROGRAMS.map((programId) => rpc<{ value: ParsedAccount[] }>("getTokenAccountsByOwner", [wallet, { programId }, { encoding: "jsonParsed" }])),
  ]);

  const amounts = new Map<string, { raw: bigint; decimals: number }>();
  if (lamports.value > 0) amounts.set(SOL_MINT, { raw: BigInt(lamports.value), decimals: SOL_DECIMALS });
  for (const p of programs) {
    for (const a of p.value) {
      const { mint, tokenAmount } = a.account.data.parsed.info;
      if (tokenAmount.amount === "0") continue;
      const prev = amounts.get(mint);
      amounts.set(mint, { raw: (prev?.raw ?? BigInt(0)) + BigInt(tokenAmount.amount), decimals: tokenAmount.decimals });
    }
  }

  // Metadata and prices in batches of 50 mints.
  const mints = [...amounts.keys()].slice(0, 200);
  const meta = new Map<string, JupToken>();
  for (let i = 0; i < mints.length; i += 50) {
    const batch = await jup<JupToken[]>(`/tokens/v2/search?query=${encodeURIComponent(mints.slice(i, i + 50).join(","))}`).catch(() => []);
    for (const t of batch) meta.set(t.id, t);
  }

  const holdings: SolHolding[] = mints.map((mint) => {
    const { raw, decimals } = amounts.get(mint)!;
    const t = meta.get(mint);
    const amount = fmt(raw, decimals);
    const price = t?.usdPrice ?? null;
    return {
      mint,
      symbol: t?.symbol ?? `${mint.slice(0, 4)}…`,
      name: t?.name ?? "Unknown token",
      icon: t?.icon,
      amount,
      priceUsd: price,
      valueUsd: price ? Number(amount) * price : null,
    };
  });
  holdings.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  return { wallet, totalUsd: holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0), holdings };
}
