import {
  arbitrum,
  avalanche,
  base,
  berachain,
  blast,
  bsc,
  celo,
  gnosis,
  linea,
  mainnet,
  mantle,
  mode,
  optimism,
  polygon,
  robinhood,
  scroll,
  sonic,
  unichain,
  worldchain,
  zksync,
} from "viem/chains";
import type { Chain } from "viem";

/**
 * Optional RPC overrides, as JSON keyed by chain id: NEXT_PUBLIC_RPC_URLS={"1":"https://…","8453":"https://…"}.
 * Public RPCs work for a demo but are rate-limited; set your own for anything real.
 */
const RPC_OVERRIDES: Record<string, string> = (() => {
  try {
    return JSON.parse(process.env.NEXT_PUBLIC_RPC_URLS || "{}");
  } catch {
    return {};
  }
})();

const withRpc = (chain: Chain): Chain => {
  const custom = RPC_OVERRIDES[String(chain.id)];
  return custom ? { ...chain, rpcUrls: { default: { http: [custom, ...chain.rpcUrls.default.http] } } } : chain;
};

/**
 * Every EVM chain the agent can swap on, and bridge between in any direction. Routes come from LI.FI (and
 * Uniswap where its Universal Router is pinned), so a chain only needs to be supported there to be added here.
 */
export const SUPPORTED_CHAINS = [
  mainnet,
  arbitrum,
  base,
  optimism,
  polygon,
  bsc,
  avalanche,
  linea,
  scroll,
  zksync,
  blast,
  mantle,
  gnosis,
  celo,
  unichain,
  sonic,
  berachain,
  mode,
  worldchain,
  robinhood,
].map(withRpc) as [Chain, ...Chain[]];

/** Used when the user names no chain and the wallet isn't on a supported one. */
export const DEFAULT_CHAIN_ID = mainnet.id;

/** Extra names people type for chains, on top of each chain's own name. */
const EXTRA_ALIASES: Record<string, number> = {
  eth: 1,
  ethereum: 1,
  mainnet: 1,
  arb: 42161,
  "arbitrum one": 42161,
  op: 10,
  optimism: 10,
  "op mainnet": 10,
  matic: 137,
  pol: 137,
  bnb: 56,
  bsc: 56,
  "bnb chain": 56,
  "binance smart chain": 56,
  avax: 43114,
  "avalanche c-chain": 43114,
  linea: 59144,
  mode: 34443,
  zksync: 324,
  "zksync era": 324,
  xdai: 100,
  bera: 80094,
  world: 480,
  "world chain": 480,
  worldchain: 480,
  robinhood: 4663,
};

export const CHAIN_ALIASES: Record<string, number> = {
  // First word of each name too: "Arbitrum One" → "arbitrum", "OP Mainnet" → "op", "Linea Mainnet" → "linea".
  ...Object.fromEntries(SUPPORTED_CHAINS.map((c) => [c.name.toLowerCase().split(" ")[0], c.id])),
  ...Object.fromEntries(SUPPORTED_CHAINS.map((c) => [c.name.toLowerCase(), c.id])),
  ...EXTRA_ALIASES,
};

export const isSupportedChain = (id: number | undefined): id is number => SUPPORTED_CHAINS.some((c) => c.id === id);

export function resolveChainId(input: string | number): number | null {
  if (typeof input === "number") return isSupportedChain(input) ? input : null;
  const n = Number(input);
  if (Number.isInteger(n) && isSupportedChain(n)) return n;
  return CHAIN_ALIASES[input.trim().toLowerCase()] ?? null;
}

export const getChain = (id: number) => SUPPORTED_CHAINS.find((c) => c.id === id);

export function chainName(id: number): string {
  return getChain(id)?.name ?? `Chain ${id}`;
}

export const nativeSymbol = (id: number) => getChain(id)?.nativeCurrency.symbol ?? "ETH";

export function explorerTx(chainId: number, hash: string): string | undefined {
  const url = getChain(chainId)?.blockExplorers?.default.url;
  return url ? `${url}/tx/${hash}` : undefined;
}

export function explorerAddress(chainId: number, address: string): string | undefined {
  const url = getChain(chainId)?.blockExplorers?.default.url;
  return url ? `${url}/address/${address}` : undefined;
}

export const NATIVE = "0x0000000000000000000000000000000000000000" as const;
