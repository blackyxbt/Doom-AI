import { getAddress, isAddress } from "viem";

const API = "https://trade-api.gateway.uniswap.org/v1";
/** Universal Router 2.1.2 — 2.0/2.1.1 were sunset on Oct 21, 2026. */
export const UR_VERSION = "2.1.2";

/**
 * Universal Router 2.1.2 deployments, by chain id. Uniswap is only used on chains listed here, and every /swap
 * tx is checked against the pinned address. Swaps on any other chain route through LI.FI instead. Add chains
 * with UNIVERSAL_ROUTERS={"8453":"0x…"} after checking each address on Uniswap's deployment page and the
 * chain's explorer.
 */
const PINNED_ROUTERS: Record<number, `0x${string}`> = {
  4663: "0x204FAca1764B154221e35c0d20aBb3c525710498",
};

export const UNIVERSAL_ROUTER: Record<number, `0x${string}`> = (() => {
  const out = { ...PINNED_ROUTERS };
  try {
    for (const [id, addr] of Object.entries(JSON.parse(process.env.UNIVERSAL_ROUTERS || "{}") as Record<string, string>)) {
      if (Number.isInteger(Number(id)) && isAddress(addr)) out[Number(id)] = getAddress(addr);
    }
  } catch {
    /* malformed env: keep the pinned set */
  }
  return out;
})();

export type TxRequest = {
  to: `0x${string}`;
  data: `0x${string}`;
  value: string;
  chainId: number;
  gasLimit?: string;
};

/** True when Uniswap can quote on this chain: an API key is set and the chain's router is pinned. */
export const uniswapSupports = (chainId: number) => Boolean(process.env.UNISWAP_API_KEY && UNIVERSAL_ROUTER[chainId]);

async function call<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      "x-api-key": process.env.UNISWAP_API_KEY ?? "",
      "x-universal-router-version": UR_VERSION,
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json as { detail?: string; errorCode?: string }).detail ?? (json as { errorCode?: string }).errorCode;
    throw new Error(`Uniswap ${path} ${res.status}: ${msg ?? "request failed"}`);
  }
  return json as T;
}

function toTx(raw: Record<string, unknown> | null | undefined, fallbackChainId: number): TxRequest | null {
  if (!raw) return null;
  return {
    to: getAddress(String(raw.to)) as `0x${string}`,
    data: (raw.data as `0x${string}`) ?? "0x",
    value: raw.value ? BigInt(String(raw.value)).toString() : "0",
    chainId: Number(raw.chainId ?? fallbackChainId),
    gasLimit: raw.gasLimit ? String(raw.gasLimit) : undefined,
  };
}

export async function uniswapQuote(p: {
  swapper: string;
  tokenIn: string;
  tokenOut: string;
  amount: string;
  type: "EXACT_INPUT" | "EXACT_OUTPUT";
  slippageBps?: number;
  chainId: number;
}) {
  const chainId = p.chainId;
  const NATIVE = "0x0000000000000000000000000000000000000000";

  const [approvalRes, quoteRes] = await Promise.all([
    p.tokenIn === NATIVE
      ? Promise.resolve({ approval: null })
      : call<{ approval: Record<string, unknown> | null }>("/check_approval", {
          walletAddress: p.swapper,
          token: p.tokenIn,
          amount: p.amount,
          chainId,
          tokenOut: p.tokenOut,
          tokenOutChainId: chainId,
        }),
    call<{
      routing: string;
      quote: Record<string, unknown>;
      permitData: Record<string, unknown> | null;
    }>("/quote", {
      swapper: p.swapper,
      tokenIn: p.tokenIn,
      tokenOut: p.tokenOut,
      tokenInChainId: chainId,
      tokenOutChainId: chainId,
      amount: p.amount,
      type: p.type,
      // AMM-only for now: UniswapX orders need a separate /order + polling flow.
      protocols: ["V2", "V3", "V4"],
      routingPreference: "BEST_PRICE",
      ...(p.slippageBps ? { slippageTolerance: p.slippageBps / 100 } : { autoSlippage: "DEFAULT" }),
    }),
  ]);

  const q = quoteRes.quote as {
    input?: { amount: string };
    output?: { amount: string };
    priceImpact?: number;
    gasFeeUSD?: string;
    slippage?: number;
  };

  return {
    routing: quoteRes.routing,
    amountIn: q.input?.amount,
    amountOut: q.output?.amount,
    priceImpact: q.priceImpact,
    gasFeeUSD: q.gasFeeUSD,
    slippage: q.slippage,
    approval: toTx(approvalRes.approval, chainId),
    permitData: quoteRes.permitData,
    rawQuote: quoteRes.quote,
  };
}

/** Build the swap tx after the user has (optionally) signed the Permit2 data. */
export async function uniswapBuildSwap(p: {
  quote: Record<string, unknown>;
  chainId: number;
  permitData?: Record<string, unknown> | null;
  signature?: string;
}): Promise<TxRequest> {
  const body: Record<string, unknown> = { quote: p.quote, simulateTransaction: true, refreshGasPrice: true };
  if (p.permitData && p.signature) {
    body.permitData = p.permitData;
    body.signature = p.signature;
  }
  const res = await call<{ swap: Record<string, unknown> }>("/swap", body);
  const tx = toTx(res.swap, p.chainId);
  if (!tx) throw new Error("Uniswap /swap returned no transaction");
  const router = UNIVERSAL_ROUTER[tx.chainId];
  if (!router) throw new Error(`Refusing swap: no pinned Universal Router on chain ${tx.chainId}`);
  if (tx.to.toLowerCase() !== router.toLowerCase()) {
    throw new Error(`Refusing swap: target ${tx.to} is not the documented Universal Router ${router}`);
  }
  return tx;
}
