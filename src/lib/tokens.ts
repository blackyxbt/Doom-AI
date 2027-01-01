import { createPublicClient, erc20Abi, getAddress, http, isAddress, type Address, type PublicClient } from "viem";
import { getChain, NATIVE } from "./chains";

export type Token = {
  chainId: number;
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  priceUSD?: string;
  logoURI?: string;
  source: "native" | "lifi" | "blockscout" | "onchain";
};

const LIFI = "https://li.quest/v1";
/**
 * Blockscout explorers searched for tokens that LI.FI's list doesn't carry (long-tail and newly launched
 * tokens). Results are always shown as candidates and their decimals are read on-chain.
 */
const BLOCKSCOUT: Record<number, string> = {
  1: "https://eth.blockscout.com/api/v2",
  10: "https://optimism.blockscout.com/api/v2",
  100: "https://gnosis.blockscout.com/api/v2",
  8453: "https://base.blockscout.com/api/v2",
  4663: "https://robinhoodchain.blockscout.com/api/v2",
};

type Reader = Pick<PublicClient, "readContract" | "getBalance" | "getCode">;
const clients = new Map<number, Reader>();
export function publicClient(chainId: number): Reader {
  const cached = clients.get(chainId);
  if (cached) return cached;
  const chain = getChain(chainId);
  if (!chain) throw new Error(`Unsupported chain ${chainId}`);
  const c = createPublicClient({ transport: http(chain.rpcUrls.default.http[0]) }) as unknown as Reader;
  clients.set(chainId, c);
  return c;
}

export function lifiHeaders(): HeadersInit {
  const h: Record<string, string> = { accept: "application/json" };
  if (process.env.LIFI_API_KEY) h["x-lifi-api-key"] = process.env.LIFI_API_KEY;
  return h;
}

// ---- LI.FI token list cache (per chain, 10 min) ----
const listCache = new Map<number, { at: number; tokens: Token[] }>();
async function lifiTokens(chainId: number): Promise<Token[]> {
  const hit = listCache.get(chainId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.tokens;
  try {
    const res = await fetch(`${LIFI}/tokens?chains=${chainId}`, { headers: lifiHeaders() });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { tokens: Record<string, Array<Record<string, unknown>>> };
    const tokens: Token[] = (json.tokens[String(chainId)] ?? []).map((t) => ({
      chainId,
      address: getAddress(String(t.address)),
      symbol: String(t.symbol),
      name: String(t.name),
      decimals: Number(t.decimals),
      priceUSD: t.priceUSD ? String(t.priceUSD) : undefined,
      logoURI: t.logoURI ? String(t.logoURI) : undefined,
      source: "lifi",
    }));
    listCache.set(chainId, { at: Date.now(), tokens });
    return tokens;
  } catch {
    return hit?.tokens ?? [];
  }
}

/** LI.FI's token list for a chain (cached 10 min). */
export const listedTokens = (chainId: number) => lifiTokens(chainId);

// ---- single-token price cache (5 min) for tokens LI.FI prices but leaves off its list, e.g. new launches ----
const priceCache = new Map<string, { at: number; price: number | null }>();
async function lifiTokenPrice(chainId: number, address: string): Promise<number | null> {
  const key = `${chainId}:${address.toLowerCase()}`;
  const hit = priceCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.price;
  try {
    const res = await fetch(`${LIFI}/token?chain=${chainId}&token=${address}`, { headers: lifiHeaders() });
    if (!res.ok) throw new Error(String(res.status));
    const p = Number(((await res.json()) as { priceUSD?: string }).priceUSD);
    const price = Number.isFinite(p) && p > 0 ? p : null;
    priceCache.set(key, { at: Date.now(), price });
    return price;
  } catch {
    return hit?.price ?? null;
  }
}

/** Current USD spot price from LI.FI — its token list first, then its single-token lookup. */
export async function getTokenPriceUSD(token: Token): Promise<number | null> {
  const listed = (await lifiTokens(token.chainId)).find(
    (candidate) => candidate.address.toLowerCase() === token.address.toLowerCase(),
  );
  const price = Number(listed?.priceUSD ?? token.priceUSD);
  if (Number.isFinite(price) && price > 0) return price;
  return lifiTokenPrice(token.chainId, token.address);
}

async function onchainToken(chainId: number, address: Address): Promise<Token | null> {
  try {
    const c = publicClient(chainId);
    const [symbol, name, decimals] = await Promise.all([
      c.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      c.readContract({ address, abi: erc20Abi, functionName: "name" }),
      c.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ]);
    return { chainId, address, symbol, name, decimals, source: "onchain" };
  } catch {
    return null;
  }
}

async function blockscoutSearch(query: string, chainId: number): Promise<Token[]> {
  const api = BLOCKSCOUT[chainId];
  if (!api) return [];
  try {
    const res = await fetch(`${api}/search?q=${encodeURIComponent(query)}`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { items?: Array<Record<string, unknown>> };
    const out: Token[] = [];
    for (const it of json.items ?? []) {
      if (it.type !== "token") continue;
      const addr = String(it.address_hash ?? it.address ?? "");
      if (!isAddress(addr)) continue;
      // Always read decimals on-chain — never trust a search index for amounts.
      const t = await onchainToken(chainId, getAddress(addr));
      if (t) out.push({ ...t, source: "blockscout" });
      if (out.length >= 5) break;
    }
    return out;
  } catch {
    return [];
  }
}

function nativeToken(chainId: number): Token {
  const chain = getChain(chainId);
  return {
    chainId,
    address: NATIVE,
    symbol: chain?.nativeCurrency.symbol ?? "ETH",
    name: chain?.nativeCurrency.name ?? "Ether",
    decimals: chain?.nativeCurrency.decimals ?? 18,
    source: "native",
  };
}

/**
 * Resolve a symbol, name or address to tokens on a chain. Returns ranked candidates;
 * the agent must ask the user to disambiguate when there is more than one plausible match.
 */
export async function findTokens(query: string, chainId: number): Promise<Token[]> {
  const q = query.trim().replace(/^\$(?=[a-z])/i, "");
  const native = nativeToken(chainId);
  if (q.toLowerCase() === native.symbol.toLowerCase() || q.toLowerCase() === NATIVE.toLowerCase()) {
    const listed = (await lifiTokens(chainId)).find((t) => t.address.toLowerCase() === NATIVE.toLowerCase());
    return [{ ...native, priceUSD: listed?.priceUSD }];
  }

  if (isAddress(q)) {
    const addr = getAddress(q);
    const listed = (await lifiTokens(chainId)).find((t) => t.address === addr);
    if (listed) return [listed];
    const t = await onchainToken(chainId, addr);
    return t ? [t] : [];
  }

  const list = await lifiTokens(chainId);
  const lower = q.toLowerCase();
  const exact = list.filter((t) => t.symbol.toLowerCase() === lower);
  const partial = list.filter(
    (t) =>
      !exact.includes(t) &&
      (t.symbol.toLowerCase().includes(lower) || t.name.toLowerCase().includes(lower)),
  );
  let results = [...exact, ...partial];

  // Fall back to the chain's explorer index for anything LI.FI doesn't list.
  if (exact.length === 0) {
    const extra = await blockscoutSearch(q, chainId);
    results = [...extra.filter((e) => !results.some((r) => r.address === e.address)), ...results];
  }
  return results.slice(0, 8);
}

export async function getBalances(owner: Address, chainId: number, tokens: Token[]) {
  const c = publicClient(chainId);
  return Promise.all(
    tokens.map(async (t) => {
      const raw =
        t.address === NATIVE
          ? await c.getBalance({ address: owner })
          : await c.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
      return { token: t, raw: raw.toString() };
    }),
  );
}
