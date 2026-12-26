import { tool } from "ai";
import { z } from "zod";
import { type SolSwapPlan } from "./solana";
import { getSolPortfolio, planSolSwap, searchSolTokens } from "./solana-server";

/** System-prompt rules for the Solana tools; appended only when Solana is enabled. */
export const SOLANA_PROMPT = `
Solana (separate wallet, e.g. Phantom / Solflare / Backpack):
7. If the user asks for anything on Solana — SOL, SPL tokens, Solana memecoins, or xStocks (Solana stock tokens such as NVDAx, TSLAx, SPYx) — use the solana_* tools, never the EVM ones. Solana swaps route through Jupiter. "Stock on Solana" means the xStock (e.g. NVDA → NVDAx).
8. Solana needs the user's Solana wallet connected (the "Solana" button). If it isn't, ask them to connect it.
9. When a Solana token is ambiguous, list the candidates (symbol, name, short mint) and ask. Never pick an unverified look-alike. Always relay the card's safety warnings for memecoins in one line.
10. "Sell all" / "max" on Solana: call solana_balances first, and keep about 0.01 SOL for network fees when selling SOL.
11. Bridges between Solana and other chains aren't available yet — say so if asked.`;

const forModel = (output: unknown) => {
  const o = output as { solPlan?: SolSwapPlan };
  if (!o?.solPlan) return { type: "json" as const, value: output as never };
  const p = o.solPlan;
  return {
    type: "json" as const,
    value: {
      shownToUserAsCard: true,
      chain: "Solana",
      provider: p.provider,
      from: `${p.from.amount} ${p.from.symbol}`,
      to: `${p.to.amount} ${p.to.symbol}`,
      minReceived: p.to.minAmount,
      priceImpactPct: p.priceImpactPct,
      valueUsd: p.valueUsd,
      route: p.route,
      warnings: p.warnings,
    } as never,
  };
};

export function buildSolanaTools(solWallet: string | undefined) {
  const needWallet = { error: "No Solana wallet connected. Ask the user to connect one with the Solana button." };

  return {
    solana_find_token: tool({
      description: "Look up Solana tokens (SOL, USDC, memecoins, xStocks like NVDAx) by symbol, name or mint address.",
      inputSchema: z.object({ query: z.string().describe("Symbol, name or mint address") }),
      execute: async ({ query }) => {
        const found = await searchSolTokens(query).catch(() => []);
        return {
          chain: "Solana",
          tokens: found.slice(0, 8).map((t) => ({
            symbol: t.symbol,
            name: t.name,
            mint: t.id,
            verified: Boolean(t.isVerified),
            usdPrice: t.usdPrice,
            liquidityUsd: t.liquidity ? Math.round(t.liquidity) : undefined,
          })),
        };
      },
    }),

    solana_balances: tool({
      description: "Get the connected Solana wallet's balances (SOL and all tokens) with USD values.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!solWallet) return needWallet;
        const p = await getSolPortfolio(solWallet).catch((e: Error) => ({ error: e.message }));
        if ("error" in p) return { error: `Couldn't read Solana balances: ${p.error}` };
        return {
          totalUsd: Math.round(p.totalUsd * 100) / 100,
          holdings: p.holdings.slice(0, 20).map((h) => ({ symbol: h.symbol, mint: h.mint, amount: h.amount, valueUsd: h.valueUsd })),
        };
      },
    }),

    solana_quote_swap: tool({
      description:
        "Quote a swap on Solana through Jupiter between any two Solana tokens (SOL, USDC, memecoins, xStocks such as NVDAx). For 'spend $10 of SOL' pass amountUSD. Renders a card the user signs in their Solana wallet; never claims the swap is done.",
      inputSchema: z
        .object({
          fromToken: z.string().describe("Symbol or mint of the token to sell"),
          toToken: z.string().describe("Symbol or mint of the token to buy"),
          amount: z.string().optional().describe("Amount of fromToken, e.g. '0.5'"),
          amountUSD: z.string().optional().describe("USD value of fromToken to spend"),
          slippageBps: z.number().int().min(1).max(500).optional(),
        })
        .refine((i) => Boolean(i.amount) !== Boolean(i.amountUSD), { message: "Provide exactly one of amount or amountUSD." }),
      execute: async (input) => {
        if (!solWallet) return needWallet;
        return planSolSwap({ wallet: solWallet, ...input }).catch((e: Error) => ({ error: `Jupiter is unavailable: ${e.message}` }));
      },
      toModelOutput: ({ output }) => forModel(output),
    }),
  };
}
