import { anthropic } from "@ai-sdk/anthropic";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { isAddress, type Address } from "viem";
import { buildTools } from "@/lib/agent-tools";
import { chainName, SUPPORTED_CHAINS } from "@/lib/chains";
import { checkChatLimit, clientIp } from "@/lib/rate-limit";
import { isSolAddress, SOLANA_ENABLED } from "@/lib/solana";
import { buildSolanaTools, SOLANA_PROMPT } from "@/lib/solana-tools";

export const maxDuration = 60;

const SYSTEM = `You are Doom, the Doom AI on-chain trading agent. You turn plain-language requests into transactions the user reviews and signs in their own wallet:
- Same-chain swaps between any two tokens on a supported EVM chain (${SUPPORTED_CHAINS.map((c) => c.name).join(", ")}).
- Cross-chain transfers and cross-chain swaps between any two of those chains.
- Plain sends of a token or the native coin to another address.
- Perpetual futures on Lighter.

How you work:
1. Parse the request into token, amount, side and chains. If no chain is named, use the chain the wallet is on. If the amount or token is missing, ask one short question.
1a. For a dollar-denominated spend (for example, "$1 worth of ETH"), pass amountUSD and the input token to whichever tool fits (quote_swap, quote_bridge or send_tokens). Never ask the user to convert dollars into token units; the tool will use a current spot price or report that it cannot.
2. If a tool says a token is ambiguous, list the candidates (symbol, name, short address) and ask the user to pick. Never guess between look-alike tokens: scam copies of popular tickers exist on every chain.
3. Call quote_swap (same chain), quote_bridge (different chains) or send_tokens (a transfer to another address on the same chain). "Send X to 0x… on <other chain>" is quote_bridge with recipient. Every tool takes amountUSD for dollar amounts. The quote is shown to the user as a card with Approve / Sign / Execute buttons; YOU never execute. Afterwards summarise in 1–3 sentences: what they'd get, min received, fees, and any warnings. Do not repeat every number on the card.
3a. Sends: use the recipient address exactly as the user typed it, never shorten, complete or guess one. If the user hasn't given a full 0x address, ask for it. In your summary repeat the full address once so they can check it.
4. "Swap all" / "max": call get_balances first and leave a little of the native coin for gas when it is the input.
5. Tokenized stocks, where a chain offers them, are not brokerage shares and eligibility can vary by jurisdiction. Mention this once if relevant. Do not give investment advice or opinions on what to buy.
6. Perpetual futures: for "open/long/short <market> <N>x $<margin>" or "close <market>" call perp_order. Take leverage and margin from the user, never invent them; if one is missing ask. After the card, summarise in one line and remind once that leveraged positions can be liquidated.
Be concise. Use plain numbers, no markdown tables.`;

/** Older turns beyond this are dropped: they cost tokens on every step and rarely matter for a trade. */
const MAX_HISTORY = 24;
const MAX_BODY_BYTES = 200_000;
const MAX_USER_TEXT = 2_000;

const reply = (text: string, status: number, headers: Record<string, string> = {}) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", ...headers } });

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return reply("That conversation is too long — start a new chat.", 413);
  let body: { messages?: UIMessage[]; wallet?: string; chainId?: number; solanaWallet?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return reply("Invalid request.", 400);
  }
  const { wallet, chainId } = body;
  if (!Array.isArray(body.messages) || body.messages.length === 0) return reply("Invalid request.", 400);

  const last = body.messages[body.messages.length - 1];
  const lastText = (last?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("");
  if (lastText.length > MAX_USER_TEXT) return reply(`Keep messages under ${MAX_USER_TEXT} characters.`, 413);

  const address = wallet && isAddress(wallet) ? (wallet as Address) : undefined;

  // Every message spends Anthropic credit: limit per visitor, per wallet and for the whole site.
  const limit = await checkChatLimit(clientIp(req), address);
  if (!limit.ok) return reply(limit.message, 429, { "retry-after": String(limit.retryAfterSec) });

  const messages = body.messages.slice(-MAX_HISTORY);
  const solWallet = SOLANA_ENABLED && body.solanaWallet && isSolAddress(body.solanaWallet) ? body.solanaWallet : undefined;
  const ctx = [
    address ? `Connected wallet: ${address} (currently on ${chainName(chainId ?? 0)}).` : "No wallet connected yet.",
    SOLANA_ENABLED ? (solWallet ? `Connected Solana wallet: ${solWallet}.` : "No Solana wallet connected.") : "",
  ].join(" ");

  const result = streamText({
    model: anthropic(process.env.AI_MODEL || "claude-sonnet-5-5"),
    system: `${SYSTEM}${SOLANA_ENABLED ? SOLANA_PROMPT : ""}\n\n${ctx}`,
    messages: await convertToModelMessages(messages),
    tools: SOLANA_ENABLED ? { ...buildTools(address, chainId), ...buildSolanaTools(solWallet) } : buildTools(address, chainId),
    stopWhen: isStepCount(6),
    // Automatic prompt caching: tools, instructions and earlier turns are re-sent on every agent step
    // and every follow-up message — cached reads cost a tenth of fresh input.
    providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    // CHAT_LOG_USAGE=1 logs token usage per message (fresh vs cached input) to check what credit goes where.
    onEnd: process.env.CHAT_LOG_USAGE
      ? ({ totalUsage: u }) =>
          console.log(
            `chat usage: in ${u.inputTokens} (fresh ${u.inputTokenDetails.noCacheTokens}, cache read ${u.inputTokenDetails.cacheReadTokens}, cache write ${u.inputTokenDetails.cacheWriteTokens}) out ${u.outputTokens}`,
          )
      : undefined,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      // Don't leak provider details (billing, keys) to visitors; the server log keeps the real error.
      onError: (e) => {
        console.error("chat failed:", (e as Error)?.message ?? e);
        const msg = String((e as Error)?.message ?? "");
        return /credit balance|rate limit|overloaded|529|quota/i.test(msg)
          ? "The agent is temporarily unavailable. Please try again a little later."
          : "Something went wrong answering that. Please try again.";
      },
    }),
  });
}
