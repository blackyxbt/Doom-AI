/**
 * Public trade feed — shared by the browser (builds what the wallet signs) and the server (rebuilds it
 * to verify). Users opt in per trade by signing a gasless message; nothing is published otherwise.
 */
export type FeedTrade = {
  kind: "swap" | "bridge";
  fromAmount: string;
  fromSymbol: string;
  fromChainId: number;
  toAmount: string;
  toSymbol: string;
  toChainId: number;
};

export type FeedVia = "uniswap" | "intent-router" | "lifi";

export type FeedEntry = FeedTrade & {
  id: string;
  chainId: number;
  hash: `0x${string}`;
  wallet: `0x${string}`;
  via: FeedVia;
  blockTime: number; // unix seconds, from the chain
  publishedAt: number; // unix ms
};

export const feedId = (chainId: number, hash: string) => `${chainId}:${hash.toLowerCase()}`;

/** Signatures older or newer than this are rejected. */
export const SIGNATURE_WINDOW_MS = 10 * 60_000;

export function publishMessage(p: { chainId: number; hash: string; trade: FeedTrade; issuedAt: string }) {
  const t = p.trade;
  return [
    "Doom AI - publish this trade on the public feed",
    `Chain: ${p.chainId}`,
    `Transaction: ${p.hash.toLowerCase()}`,
    `Trade: ${t.kind} ${t.fromAmount} ${t.fromSymbol} (chain ${t.fromChainId}) -> ${t.toAmount} ${t.toSymbol} (chain ${t.toChainId})`,
    `Issued: ${p.issuedAt}`,
  ].join("\n");
}

export function removeMessage(p: { chainId: number; hash: string; issuedAt: string }) {
  return [
    "Doom AI - remove this trade from the public feed",
    `Chain: ${p.chainId}`,
    `Transaction: ${p.hash.toLowerCase()}`,
    `Issued: ${p.issuedAt}`,
  ].join("\n");
}

/** Display-safe amount: up to 6 significant decimals, no exponent. */
export function feedAmount(s: string): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  return n.toLocaleString("en-US", { maximumFractionDigits: n >= 1 ? 4 : 8 });
}
