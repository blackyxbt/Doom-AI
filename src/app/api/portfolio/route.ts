import { DEFAULT_CHAIN_ID } from "@/lib/chains";
import { getPortfolio } from "@/lib/portfolio";

/** GET /api/portfolio?wallet=0x…&chainId=8453 — one chain's holdings with USD values. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const wallet = params.get("wallet") ?? "";
  const chainId = Number(params.get("chainId") ?? DEFAULT_CHAIN_ID);
  try {
    return Response.json(await getPortfolio(wallet, chainId), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const msg = (e as Error).message;
    const bad = msg === "Invalid wallet" || msg === "Unsupported chain";
    return Response.json({ error: bad ? msg : "Couldn't read balances right now" }, { status: bad ? 400 : 502 });
  }
}
