import { z } from "zod";
import { isSolAddress, SOLANA_ENABLED } from "@/lib/solana";
import { buildSolSwapTx } from "@/lib/solana-server";

const Body = z.object({
  user: z.string().refine(isSolAddress, "invalid wallet"),
  quote: z.object({ inputMint: z.string(), outputMint: z.string(), inAmount: z.string(), outAmount: z.string() }).passthrough(),
});

/** POST /api/solana/swap { user, quote } — Jupiter builds the transaction; the user's wallet signs and sends it. */
export async function POST(req: Request) {
  if (!SOLANA_ENABLED) return Response.json({ error: "Solana isn't enabled" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  try {
    return Response.json({ tx: await buildSolSwapTx(parsed.data.quote, parsed.data.user) });
  } catch (e) {
    return Response.json({ error: (e as Error).message || "Couldn't build the swap — the quote may have expired" }, { status: 502 });
  }
}
