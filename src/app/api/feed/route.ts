import { getAddress, isHex, type Hex } from "viem";
import { z } from "zod";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import { chainClient as client, classifyTx as classify } from "@/lib/trade-paths";
import { feedId, publishMessage, removeMessage, SIGNATURE_WINDOW_MS, type FeedEntry } from "@/lib/feed";
import { feedStore } from "@/lib/feed-store";

const hash = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const amount = z.string().regex(/^\d{1,30}(\.\d{1,18})?$/);
const symbol = z.string().regex(/^\$?[A-Za-z0-9.\-_]{1,16}$/);
const chainId = z.number().int().refine((id) => SUPPORTED_CHAINS.some((c) => c.id === id), "unsupported chain");

const Publish = z.object({
  chainId,
  hash,
  issuedAt: z.string().datetime(),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
  trade: z.object({
    kind: z.enum(["swap", "bridge"]),
    fromAmount: amount,
    fromSymbol: symbol,
    fromChainId: chainId,
    toAmount: amount,
    toSymbol: symbol,
    toChainId: chainId,
  }),
});

const Remove = z.object({
  chainId,
  hash,
  issuedAt: z.string().datetime(),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
});

const fresh = (issuedAt: string) => Math.abs(Date.now() - Date.parse(issuedAt)) <= SIGNATURE_WINDOW_MS;
const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** GET /api/feed?limit=50&offset=0 — newest first. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
  try {
    const store = feedStore();
    const [entries, total] = await Promise.all([store.list(limit, offset), store.count()]);
    return Response.json({ entries, total }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail((e as Error).message, 503);
  }
}

/** POST /api/feed — publish a trade. The signer must be the wallet that sent the transaction. */
async function publish(req: Request) {
  const parsed = Publish.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request");
  const { chainId: cid, hash: h, issuedAt, signature, trade } = parsed.data;
  if (!fresh(issuedAt)) return fail("Signature expired — sign again");
  if (trade.fromChainId !== cid) return fail("Trade must start on the transaction's chain");
  if (trade.kind === "swap" && trade.toChainId !== cid) return fail("A swap stays on one chain");

  const c = client(cid);
  let tx, receipt;
  try {
    [tx, receipt] = await Promise.all([c.getTransaction({ hash: h as Hex }), c.getTransactionReceipt({ hash: h as Hex })]);
  } catch {
    return fail("Transaction not found on that chain (yet) — try again in a moment", 404);
  }
  if (receipt.status !== "success") return fail("Only successful transactions can be published");

  const via = classify(cid, tx.to, tx.input);
  if (!via) return fail("This transaction didn't go through the agent's swap or bridge paths");
  if (trade.kind === "bridge" && via !== "lifi") return fail("Bridges are only recognised through LI.FI routes");

  const message = publishMessage({ chainId: cid, hash: h, trade, issuedAt });
  // verifyMessage handles EOAs and smart-contract wallets (ERC-1271 / ERC-6492).
  const ok = await c.verifyMessage({ address: tx.from, message, signature: signature as Hex }).catch(() => false);
  if (!ok) return fail("Signature doesn't match the wallet that sent this transaction", 401);

  const store = feedStore();
  const id = feedId(cid, h);
  if (await store.get(id)) return Response.json({ ok: true, id, already: true });

  const block = await c.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null);
  const entry: FeedEntry = {
    ...trade,
    id,
    chainId: cid,
    hash: h.toLowerCase() as Hex,
    wallet: getAddress(tx.from),
    via,
    blockTime: block ? Number(block.timestamp) : Math.floor(Date.now() / 1000),
    publishedAt: Date.now(),
  };
  await store.put(entry);
  return Response.json({ ok: true, id, entry });
}

/** DELETE /api/feed — the publishing wallet can take its trade off the feed at any time. */
async function unpublish(req: Request) {
  const parsed = Remove.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request");
  const { chainId: cid, hash: h, issuedAt, signature } = parsed.data;
  if (!fresh(issuedAt) || !isHex(signature)) return fail("Signature expired — sign again");

  const store = feedStore();
  const id = feedId(cid, h);
  const entry = await store.get(id);
  if (!entry) return Response.json({ ok: true, removed: false });

  const ok = await client(cid)
    .verifyMessage({ address: entry.wallet, message: removeMessage({ chainId: cid, hash: h, issuedAt }), signature })
    .catch(() => false);
  if (!ok) return fail("Only the wallet that published this trade can remove it", 401);

  await store.remove(id);
  return Response.json({ ok: true, removed: true });
}

const storeErrors = (handler: (req: Request) => Promise<Response>) => (req: Request) =>
  handler(req).catch((e: Error) => fail(e.message, 503));

export const POST = storeErrors(publish);
export const DELETE = storeErrors(unpublish);
