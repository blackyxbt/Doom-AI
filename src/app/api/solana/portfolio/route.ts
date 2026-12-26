import { SOLANA_ENABLED } from "@/lib/solana";
import { getSolPortfolio } from "@/lib/solana-server";

/** GET /api/solana/portfolio?wallet=… — SOL and token holdings with USD values. */
export async function GET(req: Request) {
  if (!SOLANA_ENABLED) return Response.json({ error: "Solana isn't enabled" }, { status: 404 });
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  try {
    return Response.json(await getSolPortfolio(wallet), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const msg = (e as Error).message;
    return Response.json({ error: msg === "Invalid wallet" ? msg : "Couldn't read Solana balances right now" }, { status: msg === "Invalid wallet" ? 400 : 502 });
  }
}
