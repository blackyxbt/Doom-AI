import { routeThroughIntentRouter } from "@/lib/intent-router";
import { uniswapBuildSwap } from "@/lib/uniswap";

/**
 * Builds the final Uniswap swap tx once the user has signed the Permit2 message (if any).
 * Native-ETH swaps are re-targeted at IntentRouter when NEXT_PUBLIC_INTENT_ROUTER is configured for that chain.
 */
export async function POST(req: Request) {
  try {
    const { quote, chainId, permitData, signature, recipient } = await req.json();
    if (!quote || typeof quote !== "object") return Response.json({ error: "Missing quote" }, { status: 400 });
    if (!Number.isInteger(chainId)) return Response.json({ error: "Missing chainId" }, { status: 400 });
    const direct = await uniswapBuildSwap({ quote, chainId, permitData, signature });
    const tx = typeof recipient === "string" ? await routeThroughIntentRouter(direct, quote, recipient) : direct;
    return Response.json({ tx });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
