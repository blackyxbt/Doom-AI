import { createPublicClient, formatUnits, http, stringToHex, type Hex, type TransactionReceipt } from "viem";
import { SUPPORTED_CHAINS } from "./chains";
import { INTENT_ROUTER, INTENT_ROUTER_CHAIN } from "./intent-router";
import type { FeedVia } from "./feed";
import { findTokens, getTokenPriceUSD } from "./tokens";
import { UNIVERSAL_ROUTER } from "./uniswap";

const LIFI_INTEGRATOR = process.env.LIFI_INTEGRATOR || "doom-ai";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function chainClient(id: number) {
  const chain = SUPPORTED_CHAINS.find((c) => c.id === id);
  if (!chain) throw new Error(`Unsupported chain ${id}`);
  return createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0]) });
}

/** Which of the agent's paths a transaction went through, or null if it isn't recognisably ours. */
export function classifyTx(chainId: number, to: string | null, input: Hex): FeedVia | null {
  const target = to?.toLowerCase();
  if (!target) return null;
  if (INTENT_ROUTER && chainId === INTENT_ROUTER_CHAIN && target === INTENT_ROUTER.toLowerCase()) return "intent-router";
  if (UNIVERSAL_ROUTER[chainId] && target === UNIVERSAL_ROUTER[chainId].toLowerCase()) return "uniswap";
  // LI.FI calldata embeds the integrator string we pass with every quote.
  if (input.toLowerCase().includes(stringToHex(LIFI_INTEGRATOR).slice(2).toLowerCase())) return "lifi";
  return null;
}

/**
 * USD value a wallet put into a transaction: the ETH it sent, or the largest ERC20 amount it transferred
 * out (read from the receipt's Transfer logs), priced from LI.FI's token list. Unpriced tokens count as 0.
 */
export async function tradeValueUsd(chainId: number, wallet: string, valueWei: bigint, receipt: TransactionReceipt) {
  let best = 0;
  if (valueWei > BigInt(0)) {
    const [native] = await findTokens("0x0000000000000000000000000000000000000000", chainId).catch(() => []);
    const price = native ? await getTokenPriceUSD(native) : null;
    if (price) best = Number(formatUnits(valueWei, 18)) * price;
  }
  const fromTopic = `0x${wallet.toLowerCase().slice(2).padStart(64, "0")}`;
  const outgoing = receipt.logs.filter(
    (l) => l.topics[0] === TRANSFER_TOPIC && l.topics.length === 3 && l.topics[1]?.toLowerCase() === fromTopic,
  );
  for (const log of outgoing.slice(0, 5)) {
    const [token] = await findTokens(log.address, chainId).catch(() => []);
    if (!token) continue;
    const price = await getTokenPriceUSD(token);
    if (!price) continue;
    best = Math.max(best, Number(formatUnits(BigInt(log.data), token.decimals)) * price);
  }
  return best;
}
