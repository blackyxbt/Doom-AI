import { SOLANA_ENABLED } from "@/lib/solana";
import { solTxStatus } from "@/lib/solana-server";

/** GET /api/solana/status?sig=… — pending | confirmed | failed. */
export async function GET(req: Request) {
  if (!SOLANA_ENABLED) return Response.json({ error: "Solana isn't enabled" }, { status: 404 });
  const sig = new URL(req.url).searchParams.get("sig") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) return Response.json({ error: "Invalid signature" }, { status: 400 });
  try {
    return Response.json({ status: await solTxStatus(sig) }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ status: "pending" });
  }
}
