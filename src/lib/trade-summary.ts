import { formatUnits, getAddress, type Hex } from "viem";
import { chainName, nativeSymbol } from "./chains";
import { chainClient, classifyTx } from "./trade-paths";
import type { FeedVia } from "./feed";
import { getJSON, setJSON } from "./kv";
import { findTokens } from "./tokens";

/**
 * What a shareable trade card shows — read entirely from the chain (never from the sharer), so a card
 * can't claim amounts that didn't happen. Only transactions that went through the agent's paths qualify.
 */
export type TradeLeg = { amount: string; symbol: string };
export type TradeSummary = {
  chainId: number;
  chain: string;
  hash: Hex;
  wallet: `0x${string}`;
  kind: "swap" | "bridge";
  via: FeedVia;
  out: TradeLeg | null;
  in: TradeLeg | null;
  blockTime: number;
};

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const WITHDRAWAL = "0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65"; // WETH Withdrawal(src, wad)

export function fmtAmount(raw: bigint, decimals: number): string {
  const n = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(n)) return formatUnits(raw, decimals);
  return n >= 1
    ? n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 4 })
    : n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

async function leg(chainId: number, token: string, raw: bigint): Promise<TradeLeg | null> {
  const [t] = await findTokens(token, chainId).catch(() => []);
  return t ? { amount: fmtAmount(raw, t.decimals), symbol: t.symbol } : null;
}

const isHash = (h: string) => /^0x[0-9a-fA-F]{64}$/.test(h);

export async function getTradeSummary(chainId: number, hash: string): Promise<TradeSummary | null> {
  if (!isHash(hash)) return null;
  const key = `card:${chainId}:${hash.toLowerCase()}`;
  const cached = await getJSON<TradeSummary>(key).catch(() => null);
  if (cached) return cached;

  let c;
  try {
    c = chainClient(chainId);
  } catch {
    return null;
  }
  const [tx, receipt] = await Promise.all([
    c.getTransaction({ hash: hash as Hex }).catch(() => null),
    c.getTransactionReceipt({ hash: hash as Hex }).catch(() => null),
  ]);
  if (!tx || !receipt || receipt.status !== "success") return null;
  const via = classifyTx(chainId, tx.to, tx.input);
  if (!via) return null;

  const wallet = getAddress(tx.from);
  const topic = `0x${wallet.toLowerCase().slice(2).padStart(64, "0")}`;
  const transfers = receipt.logs.filter((l) => l.topics[0] === TRANSFER && l.topics.length === 3);

  // What the wallet paid: ETH sent with the tx, else the first token it transferred out.
  let out: TradeLeg | null = null;
  if (tx.value > BigInt(0)) out = { amount: fmtAmount(tx.value, 18), symbol: nativeSymbol(chainId) };
  else {
    const sent = transfers.find((l) => l.topics[1]?.toLowerCase() === topic);
    if (sent) out = await leg(chainId, sent.address, BigInt(sent.data));
  }

  // What it received: the last token transferred to it, else ETH unwrapped from WETH on its behalf.
  let got: TradeLeg | null = null;
  const received = [...transfers].reverse().find((l) => l.topics[2]?.toLowerCase() === topic);
  if (received) got = await leg(chainId, received.address, BigInt(received.data));
  else {
    const unwrap = receipt.logs.find((l) => l.topics[0] === WITHDRAWAL);
    if (unwrap) got = { amount: fmtAmount(BigInt(unwrap.data), 18), symbol: nativeSymbol(chainId) };
  }

  const block = await c.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null);
  const summary: TradeSummary = {
    chainId,
    chain: chainName(chainId),
    hash: hash.toLowerCase() as Hex,
    wallet,
    kind: via === "lifi" && !got ? "bridge" : "swap",
    via,
    out,
    in: got,
    blockTime: block ? Number(block.timestamp) : Math.floor(Date.now() / 1000),
  };
  // Settled transactions never change: cache for a month so X's crawler doesn't hammer the RPC.
  await setJSON(key, summary, 30 * 24 * 3600).catch(() => {});
  return summary;
}

export const tradeHeadline = (s: TradeSummary) =>
  s.kind === "bridge"
    ? `Bridged ${s.out ? `${s.out.amount} ${s.out.symbol}` : "funds"} from ${s.chain}`
    : `Swapped ${s.out ? `${s.out.amount} ${s.out.symbol}` : "tokens"} → ${s.in ? `${s.in.amount} ${s.in.symbol}` : "tokens"}`;
