import { erc20Abi, formatUnits, getAddress, isAddress } from "viem";
import { getChain, NATIVE } from "./chains";
import { chainClient } from "./trade-paths";
import { listedTokens } from "./tokens";

export type Holding = {
  address: `0x${string}`;
  symbol: string;
  name: string;
  logoURI?: string;
  amount: string; // display units
  priceUsd: number | null;
  valueUsd: number | null;
};
export type Portfolio = { wallet: `0x${string}`; chainId: number; totalUsd: number; holdings: Holding[]; checked: number };

/**
 * Balances of every token LI.FI lists on one chain plus the native coin, read in one Multicall3 sweep and
 * valued at LI.FI spot prices. No cost basis yet, so no P&L.
 */
export async function getPortfolio(wallet: string, chainId: number): Promise<Portfolio> {
  if (!isAddress(wallet)) throw new Error("Invalid wallet");
  const chain = getChain(chainId);
  if (!chain) throw new Error("Unsupported chain");
  const owner = getAddress(wallet);
  const c = chainClient(chainId);
  const tokens = (await listedTokens(chainId)).filter((t) => t.address !== NATIVE);

  const [eth, balances, priceList] = await Promise.all([
    c.getBalance({ address: owner }),
    c.multicall({
      contracts: tokens.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [owner] }) as const),
      allowFailure: true,
      batchSize: 131_072, // bytes of calldata per eth_call: large token lists (thousands on Ethereum) stay at a few RPC calls
    }),
    listedTokens(chainId),
  ]);

  const holdings: Holding[] = [];
  const native = chain.nativeCurrency;
  const nativePrice = Number(priceList.find((t) => t.address === NATIVE)?.priceUSD) || null;
  if (eth > BigInt(0)) {
    const amount = formatUnits(eth, native.decimals);
    holdings.push({ address: NATIVE, symbol: native.symbol, name: native.name, amount, priceUsd: nativePrice, valueUsd: nativePrice ? Number(amount) * nativePrice : null });
  }
  balances.forEach((r, i) => {
    if (r.status !== "success" || !r.result) return;
    const raw = r.result as bigint;
    if (raw === BigInt(0)) return;
    const t = tokens[i];
    const price = Number(t.priceUSD) || null;
    const amount = formatUnits(raw, t.decimals);
    holdings.push({ address: t.address, symbol: t.symbol, name: t.name, logoURI: t.logoURI, amount, priceUsd: price, valueUsd: price ? Number(amount) * price : null });
  });

  holdings.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  const totalUsd = holdings.reduce((sum, h) => sum + (h.valueUsd ?? 0), 0);
  return { wallet: owner, chainId, totalUsd, holdings, checked: tokens.length + 1 };
}
