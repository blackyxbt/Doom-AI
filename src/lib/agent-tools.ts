import { tool } from "ai";
import { encodeFunctionData, erc20Abi, formatUnits, getAddress, isAddress, parseUnits, type Address } from "viem";
import { z } from "zod";
import { chainName, DEFAULT_CHAIN_ID, isSupportedChain, NATIVE, resolveChainId, SUPPORTED_CHAINS } from "./chains";
import { lifiQuote } from "./lifi";
import { planPerp } from "./perps-server";
import { findTokens, getBalances, getTokenPriceUSD, publicClient, type Token } from "./tokens";
import { uniswapQuote, uniswapSupports, type TxRequest } from "./uniswap";

export type TokenView = Pick<Token, "symbol" | "name" | "address" | "decimals" | "chainId">;

/** What the UI renders as an executable card. Amounts are already formatted for display. */
export type ExecutionPlan = {
  kind: "swap" | "bridge" | "send";
  provider: string;
  chainId: number; // chain the user signs on
  toChainId: number;
  from: TokenView & { amount: string };
  to: TokenView & { amount: string; minAmount?: string };
  priceImpact?: number;
  feesUSD?: number;
  gasUSD?: number;
  durationSec?: number;
  approval: TxRequest | null;
  /** Uniswap-only: Permit2 typed data to sign, then POST /api/swap to build the final tx. */
  permitData?: Record<string, unknown> | null;
  uniswapQuote?: Record<string, unknown>;
  /** Ready-to-send tx (LI.FI routes, direct transfers, or Uniswap after /api/swap). */
  tx?: TxRequest;
  /** Where the funds go, when it isn't the connected wallet. */
  recipient?: `0x${string}`;
  warnings: string[];
  requestedUSD?: number;
};

const view = (t: Token): TokenView => ({
  symbol: t.symbol,
  name: t.name,
  address: t.address,
  decimals: t.decimals,
  chainId: t.chainId,
});

type Resolved = { ok: true; token: Token } | { ok: false; error: string; candidates?: TokenView[] };

async function resolveOne(query: string, chainId: number): Promise<Resolved> {
  const found = await findTokens(query, chainId);
  if (found.length === 0) return { ok: false, error: `No token matching "${query}" on ${chainName(chainId)}.` };
  const exact = found.filter(
    (t) => t.symbol.toLowerCase() === query.toLowerCase() || t.address.toLowerCase() === query.toLowerCase(),
  );
  if (exact.length === 1) return { ok: true, token: exact[0] };
  return {
    ok: false,
    error: `"${query}" is ambiguous on ${chainName(chainId)}. Ask the user which one, then retry with the address.`,
    candidates: found.map(view),
  };
}

async function balanceWarning(owner: Address, t: Token, amount: bigint): Promise<string | null> {
  try {
    const [b] = await getBalances(owner, t.chainId, [t]);
    if (BigInt(b.raw) < amount) {
      return `Insufficient ${t.symbol}: wallet has ${formatUnits(BigInt(b.raw), t.decimals)}, needs ${formatUnits(amount, t.decimals)}.`;
    }
  } catch {
    /* RPC hiccup — the wallet will catch it at signing time */
  }
  return null;
}

/** Converts a USD amount to raw units of a token at its current spot price. */
async function usdToRaw(t: Token, amountUSD: string): Promise<{ raw: bigint } | { error: string }> {
  const usd = Number(amountUSD);
  if (!Number.isFinite(usd) || usd <= 0) return { error: "Enter a positive USD amount." };
  const price = await getTokenPriceUSD(t);
  if (!price) return { error: `I can't get a current USD price for ${t.symbol}. Ask for an amount in ${t.symbol} instead.` };
  const raw = parseUnits((usd / price).toFixed(Math.min(t.decimals, 18)), t.decimals);
  if (raw <= BigInt(0)) return { error: `$${amountUSD} is too small an amount of ${t.symbol}.` };
  return { raw };
}

const USD_WARNING = "USD value is estimated from a spot price and may change before execution.";

/** Validates a recipient address and returns it checksummed, plus a warning when it's a contract. */
async function checkRecipient(input: string, chainId: number): Promise<{ address: `0x${string}`; warning?: string } | { error: string }> {
  const trimmed = input.trim();
  if (!isAddress(trimmed, { strict: false })) {
    return { error: `"${input}" isn't a valid address. Ask the user for a full 0x… address (ENS names aren't supported yet).` };
  }
  const address = getAddress(trimmed);
  if (address === NATIVE) return { error: "That's the zero address: funds sent there are burned. Ask for the real recipient." };
  try {
    const code = await publicClient(chainId).getCode({ address });
    if (code && code !== "0x") {
      return { address, warning: `${address} is a contract on ${chainName(chainId)}. Make sure it can receive this token, or the funds may be stuck.` };
    }
  } catch {
    /* can't tell — the wallet still shows the recipient before signing */
  }
  return { address };
}

/** Strip bulky calldata before the plan goes back into the model's context. */
const forModel = (output: unknown) => {
  if (!output || typeof output !== "object" || !("plan" in output)) return { type: "json" as const, value: output as never };
  const p = (output as { plan: ExecutionPlan }).plan;
  return {
    type: "json" as const,
    value: {
      shownToUserAsCard: true,
      kind: p.kind,
      provider: p.provider,
      from: `${p.from.amount} ${p.from.symbol} on ${chainName(p.chainId)}`,
      to: `${p.to.amount} ${p.to.symbol} on ${chainName(p.toChainId)}`,
      minReceived: p.to.minAmount,
      priceImpact: p.priceImpact,
      feesUSD: p.feesUSD,
      gasUSD: p.gasUSD,
      durationSec: p.durationSec,
      needsApproval: Boolean(p.approval),
      needsPermitSignature: Boolean(p.permitData),
      warnings: p.warnings,
      requestedUSD: p.requestedUSD,
      recipient: p.recipient,
    } as never,
  };
};

const CHAIN_LIST = SUPPORTED_CHAINS.map((c) => c.name).join(", ");

export function buildTools(wallet: Address | undefined, walletChainId?: number) {
  const needWallet = { error: "No wallet connected. Ask the user to connect a wallet first." };
  // No chain named: use the one the wallet is on, else Ethereum.
  const homeChain = isSupportedChain(walletChainId) ? walletChainId : DEFAULT_CHAIN_ID;
  const pickChain = (chain?: string) => (chain ? resolveChainId(chain) : homeChain);
  const unsupported = (chain?: string) => ({ error: `Unsupported chain "${chain}". Supported: ${CHAIN_LIST}.` });

  return {
    find_token: tool({
      description:
        "Look up tokens (e.g. USDC, WETH, ARB, or a 0x address) by symbol, name or address on an EVM chain. Defaults to the chain the wallet is on.",
      inputSchema: z.object({
        query: z.string().describe("Symbol, name or 0x address"),
        chain: z.string().optional().describe("Chain name or id; defaults to the wallet's current chain"),
      }),
      execute: async ({ query, chain }) => {
        const chainId = pickChain(chain);
        if (!chainId) return unsupported(chain);
        return { chain: chainName(chainId), tokens: (await findTokens(query, chainId)).map(view) };
      },
    }),

    get_balances: tool({
      description: "Get the connected wallet's balances for specific tokens on a chain.",
      inputSchema: z.object({
        tokens: z.array(z.string()).min(1).max(10).describe("Symbols or addresses"),
        chain: z.string().optional(),
      }),
      execute: async ({ tokens, chain }) => {
        if (!wallet) return needWallet;
        const chainId = pickChain(chain);
        if (!chainId) return unsupported(chain);
        const resolved: Token[] = [];
        const errors: string[] = [];
        for (const q of tokens) {
          const r = await resolveOne(q, chainId);
          if (r.ok) resolved.push(r.token);
          else errors.push(r.error);
        }
        const bals = await getBalances(wallet, chainId, resolved);
        return {
          chain: chainName(chainId),
          balances: bals.map((b) => ({ symbol: b.token.symbol, address: b.token.address, balance: formatUnits(BigInt(b.raw), b.token.decimals) })),
          errors,
        };
      },
    }),

    quote_swap: tool({
      description:
        "Quote a same-chain swap between any two tokens on one EVM chain. Defaults to the wallet's current chain; pass chain when the user names one. For requests such as 'spend $10 of ETH', pass amountUSD: '10' and the input token as fromToken; do not ask the user to convert dollars to token units. The server uses the latest available token spot price and returns an error if no price is available. Renders a confirmation card the user signs in their wallet. Never claims the swap is done.",
      inputSchema: z.object({
        fromToken: z.string().describe("Symbol or address of the token to sell"),
        toToken: z.string().describe("Symbol or address of the token to buy"),
        amount: z.string().optional().describe("Human-readable amount of fromToken (e.g. '0.05'); provide this or amountUSD"),
        amountUSD: z.string().optional().describe("Approximate USD value of fromToken to spend (e.g. '1' for one dollar worth of ETH); provide this or amount"),
        side: z.enum(["sell", "buy"]).default("sell").describe("'sell' = amount is of fromToken; 'buy' = amount is of toToken"),
        chain: z.string().optional().describe("Chain name or id; defaults to the wallet's current chain"),
        slippageBps: z.number().int().min(1).max(500).optional().describe("Max slippage in basis points (50 = 0.5%)"),
      }).refine((input) => Boolean(input.amount) !== Boolean(input.amountUSD), {
        message: "Provide exactly one of amount or amountUSD.",
      }),
      execute: async ({ fromToken, toToken, amount, amountUSD, side, chain, slippageBps }) => {
        if (!wallet) return needWallet;
        const chainId = pickChain(chain);
        if (!chainId) return unsupported(chain);
        const [a, b] = await Promise.all([resolveOne(fromToken, chainId), resolveOne(toToken, chainId)]);
        if (!a.ok) return a;
        if (!b.ok) return b;
        const tIn = a.token;
        const tOut = b.token;
        const exactIn = amountUSD !== undefined || side === "sell";
        let raw: string;
        if (amountUSD !== undefined) {
          const r = await usdToRaw(tIn, amountUSD);
          if ("error" in r) return r;
          raw = r.raw.toString();
        } else {
          raw = parseUnits(amount!, exactIn ? tIn.decimals : tOut.decimals).toString();
        }
        const inputAmount = amountUSD !== undefined ? formatUnits(BigInt(raw), tIn.decimals) : amount!;
        const warnings: string[] = [];
        if (amountUSD !== undefined) warnings.push(USD_WARNING);

        if (uniswapSupports(chainId)) {
          const q = await uniswapQuote({
            swapper: wallet,
            tokenIn: tIn.address,
            tokenOut: tOut.address,
            amount: raw,
            type: exactIn ? "EXACT_INPUT" : "EXACT_OUTPUT",
            slippageBps,
            chainId,
          });
          if (q.routing !== "CLASSIC" && q.routing !== "WRAP" && q.routing !== "UNWRAP") {
            return { error: `Unsupported routing ${q.routing}.` };
          }
          const amountIn = BigInt(q.amountIn ?? raw);
          const w = await balanceWarning(wallet, tIn, amountIn);
          if (w) warnings.push(w);
          if ((q.priceImpact ?? 0) > 3) warnings.push(`High price impact: ${q.priceImpact}%.`);
          const plan: ExecutionPlan = {
            kind: "swap",
            provider: "Uniswap",
            chainId,
            toChainId: chainId,
            from: { ...view(tIn), amount: formatUnits(amountIn, tIn.decimals) },
            to: { ...view(tOut), amount: formatUnits(BigInt(q.amountOut ?? 0), tOut.decimals) },
            priceImpact: q.priceImpact,
            gasUSD: q.gasFeeUSD ? Number(q.gasFeeUSD) : undefined,
            approval: q.approval,
            permitData: q.permitData,
            uniswapQuote: q.rawQuote,
            warnings,
            requestedUSD: amountUSD !== undefined ? Number(amountUSD) : undefined,
          };
          return { plan };
        }

        // Fallback: LI.FI same-chain aggregation (exact-input only).
        if (!exactIn) return { error: `Exact-output swaps aren't available on ${chainName(chainId)}. Ask the user for a sell amount instead.` };
        const q = await lifiQuote({
          fromChain: chainId,
          toChain: chainId,
          fromToken: tIn.address,
          toToken: tOut.address,
          fromAmount: raw,
          fromAddress: wallet,
          slippageBps,
        });
        const w = await balanceWarning(wallet, tIn, BigInt(raw));
        if (w) warnings.push(w);
        const plan: ExecutionPlan = {
          kind: "swap",
          provider: `LI.FI · ${q.tool}`,
          chainId,
          toChainId: chainId,
          from: { ...view(tIn), amount: inputAmount },
          to: {
            ...view(tOut),
            amount: formatUnits(BigInt(q.amountOut), tOut.decimals),
            minAmount: formatUnits(BigInt(q.amountOutMin), tOut.decimals),
          },
          feesUSD: q.feesUSD,
          gasUSD: q.gasUSD,
          approval: q.approval,
          tx: q.tx,
          warnings,
          requestedUSD: amountUSD !== undefined ? Number(amountUSD) : undefined,
        };
        return { plan };
      },
      toModelOutput: ({ output }) => forModel(output),
    }),

    quote_bridge: tool({
      description:
        `Quote moving assets from one EVM chain to another, optionally swapping into a different token on arrival (a cross-chain swap). Any pair of supported chains works: ${CHAIN_LIST}. Renders a confirmation card the user signs.`,
      inputSchema: z.object({
        fromChain: z.string().describe("Source chain name or id"),
        toChain: z.string().describe("Destination chain name or id"),
        fromToken: z.string().describe("Token on the source chain (symbol or address)"),
        toToken: z.string().optional().describe("Token to receive on the destination chain; defaults to same symbol"),
        amount: z.string().optional().describe("Human-readable amount of fromToken; provide this or amountUSD"),
        amountUSD: z.string().optional().describe("Approximate USD value of fromToken to move (e.g. '5' for five dollars of ETH); provide this or amount"),
        recipient: z.string().optional().describe("Destination 0x address if different from the connected wallet"),
        slippageBps: z.number().int().min(1).max(500).optional(),
      }).refine((input) => Boolean(input.amount) !== Boolean(input.amountUSD), {
        message: "Provide exactly one of amount or amountUSD.",
      }),
      execute: async ({ fromChain, toChain, fromToken, toToken, amount, amountUSD, recipient, slippageBps }) => {
        if (!wallet) return needWallet;
        const src = resolveChainId(fromChain);
        const dst = resolveChainId(toChain);
        if (!src || !dst) return { error: `Unsupported chain. Supported: ${CHAIN_LIST}.` };
        if (src === dst) return { error: "Same chain — use quote_swap instead." };
        const a = await resolveOne(fromToken, src);
        if (!a.ok) return a;
        const b = await resolveOne(toToken ?? a.token.symbol, dst);
        if (!b.ok) return b;
        let raw: bigint;
        if (amountUSD !== undefined) {
          const r = await usdToRaw(a.token, amountUSD);
          if ("error" in r) return r;
          raw = r.raw;
        } else {
          raw = parseUnits(amount!, a.token.decimals);
        }
        const warnings: string[] = [];
        if (amountUSD !== undefined) warnings.push(USD_WARNING);
        let to: `0x${string}` | undefined;
        if (recipient) {
          const r = await checkRecipient(recipient, dst);
          if ("error" in r) return r;
          to = r.address;
          if (to.toLowerCase() !== wallet.toLowerCase()) warnings.push(`Funds will arrive at ${to} on ${chainName(dst)}, not your connected wallet.`);
          else to = undefined;
          if (r.warning) warnings.push(r.warning);
        }
        const q = await lifiQuote({
          fromChain: src,
          toChain: dst,
          fromToken: a.token.address,
          toToken: b.token.address,
          fromAmount: raw.toString(),
          fromAddress: wallet,
          toAddress: to,
          slippageBps,
        });
        const w = await balanceWarning(wallet, a.token, raw);
        if (w) warnings.push(w);
        const plan: ExecutionPlan = {
          kind: "bridge",
          provider: `LI.FI · ${q.tool}`,
          chainId: src,
          toChainId: dst,
          from: { ...view(a.token), amount: formatUnits(raw, a.token.decimals) },
          to: {
            ...view(b.token),
            amount: formatUnits(BigInt(q.amountOut), b.token.decimals),
            minAmount: formatUnits(BigInt(q.amountOutMin), b.token.decimals),
          },
          feesUSD: q.feesUSD,
          gasUSD: q.gasUSD,
          durationSec: q.durationSec,
          approval: q.approval,
          tx: q.tx,
          warnings,
          requestedUSD: amountUSD !== undefined ? Number(amountUSD) : undefined,
          recipient: to,
        };
        return { plan };
      },
      toModelOutput: ({ output }) => forModel(output),
    }),

    send_tokens: tool({
      description:
        "Prepare a plain transfer of a token (or the chain's native coin) from the connected wallet to another address on the same chain, e.g. 'send 5 USDC to 0x… on Base' or 'send $2 of ETH to 0x…'. For sending to an address on a different chain, use quote_bridge with recipient instead. Renders a confirmation card the user signs; never claims the transfer is done.",
      inputSchema: z.object({
        token: z.string().describe("Symbol or address of the token to send, e.g. ETH, USDC"),
        recipient: z.string().describe("Recipient 0x address, exactly as the user gave it"),
        amount: z.string().optional().describe("Human-readable amount of the token; provide this or amountUSD"),
        amountUSD: z.string().optional().describe("Approximate USD value to send; provide this or amount"),
        chain: z.string().optional().describe("Chain name or id; defaults to the wallet's current chain"),
      }).refine((input) => Boolean(input.amount) !== Boolean(input.amountUSD), {
        message: "Provide exactly one of amount or amountUSD.",
      }),
      execute: async ({ token, recipient, amount, amountUSD, chain }) => {
        if (!wallet) return needWallet;
        const chainId = pickChain(chain);
        if (!chainId) return unsupported(chain);
        const r = await checkRecipient(recipient, chainId);
        if ("error" in r) return r;
        if (r.address.toLowerCase() === wallet.toLowerCase()) return { error: "That's the connected wallet itself. Ask for a different recipient." };
        const t = await resolveOne(token, chainId);
        if (!t.ok) return t;
        let raw: bigint;
        if (amountUSD !== undefined) {
          const u = await usdToRaw(t.token, amountUSD);
          if ("error" in u) return u;
          raw = u.raw;
        } else {
          raw = parseUnits(amount!, t.token.decimals);
          if (raw <= BigInt(0)) return { error: "Enter a positive amount." };
        }
        const warnings = [`Sends to ${r.address} on ${chainName(chainId)}. Check the address: transfers can't be reversed.`];
        if (r.warning) warnings.push(r.warning);
        if (amountUSD !== undefined) warnings.push(USD_WARNING);
        const w = await balanceWarning(wallet, t.token, raw);
        if (w) warnings.push(w);
        const isNative = t.token.address === NATIVE;
        const tx: TxRequest = isNative
          ? { to: r.address, data: "0x", value: raw.toString(), chainId }
          : {
              to: t.token.address,
              data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [r.address, raw] }),
              value: "0",
              chainId,
            };
        const display = formatUnits(raw, t.token.decimals);
        const plan: ExecutionPlan = {
          kind: "send",
          provider: "Direct transfer",
          chainId,
          toChainId: chainId,
          from: { ...view(t.token), amount: display },
          to: { ...view(t.token), amount: display },
          approval: null,
          tx,
          warnings,
          requestedUSD: amountUSD !== undefined ? Number(amountUSD) : undefined,
          recipient: r.address,
        };
        return { plan };
      },
      toModelOutput: ({ output }) => forModel(output),
    }),

    perp_order: tool({
      description:
        "Open or close a perpetual futures position on Lighter, e.g. 'open BTC 5x $20 margin', 'short ETH 3x with $15', 'close BTC'. Markets include crypto (BTC, ETH, SOL…) and stocks (NVDA, TSLA…). For 'open', leverage and USD margin must come from the user — ask if either is missing; 'long' is the default side. Renders an order card the user confirms and signs; never claims the position is open.",
      inputSchema: z.object({
        action: z.enum(["open", "close"]),
        market: z.string().describe("Market symbol, e.g. BTC, ETH, NVDA"),
        side: z.enum(["long", "short"]).optional().describe("open only; defaults to long"),
        leverage: z.number().min(1).max(100).optional().describe("open only, e.g. 5 for 5x"),
        marginUsd: z.number().positive().optional().describe("open only: USD (USDG) margin to put up, e.g. 20"),
      }),
      execute: async (input) => {
        if (!wallet) return needWallet;
        const perp = await planPerp({ wallet, ...input }).catch((e: Error) => ({ error: `Lighter is unavailable: ${e.message}` }));
        return "error" in perp ? perp : { perp };
      },
      toModelOutput: ({ output }) => {
        const o = output as { perp?: import("./perps").PerpPlan; error?: string };
        if (!o.perp) return { type: "json" as const, value: o as never };
        const p = o.perp;
        return {
          type: "json" as const,
          value: {
            shownToUserAsCard: true,
            action: p.action, market: p.market.symbol, side: p.side, leverage: p.leverage, marginUsd: p.marginUsd,
            size: p.size, notionalUsd: Math.round(p.notionalUsd * 100) / 100, marketPrice: p.market.lastPrice,
            depositUsdg: p.depositUsdg, warnings: p.warnings,
          } as never,
        };
      },
    }),
  };
}

export { NATIVE };
