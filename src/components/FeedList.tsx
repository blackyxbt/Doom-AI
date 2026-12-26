"use client";

import { useCallback, useEffect, useState } from "react";
import { useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import { chainName, explorerAddress, explorerTx } from "@/lib/chains";
import { feedAmount, removeMessage, type FeedEntry } from "@/lib/feed";
import { walletError } from "@/lib/wallet-errors";
import { useWallet } from "./useWallet";

const VIA: Record<FeedEntry["via"], string> = {
  uniswap: "Uniswap",
  "intent-router": "IntentRouter",
  lifi: "LI.FI",
};

function ago(unixSeconds: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unixSeconds));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function FeedList() {
  const config = useConfig();
  const { address } = useWallet();
  const [entries, setEntries] = useState<FeedEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<string>();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/feed?limit=100", { cache: "no-store" });
      const json = (await res.json()) as { entries?: FeedEntry[]; total?: number; error?: string };
      if (!res.ok) throw new Error(json.error ?? "Feed unavailable");
      setEntries(json.entries ?? []);
      setTotal(json.total ?? 0);
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, 20_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  async function remove(e: FeedEntry) {
    setRemoving(e.id);
    try {
      const issuedAt = new Date().toISOString();
      const signature = await signMessage(config, { message: removeMessage({ chainId: e.chainId, hash: e.hash, issuedAt }) });
      const res = await fetch("/api/feed", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chainId: e.chainId, hash: e.hash, issuedAt, signature }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not remove");
      await load();
    } catch (err) {
      setError(walletError(err));
    } finally {
      setRemoving(undefined);
    }
  }

  const swaps = entries?.filter((e) => e.kind === "swap").length ?? 0;
  const bridges = entries?.filter((e) => e.kind === "bridge").length ?? 0;

  return (
    <div className="feed">
      <dl className="token-facts feed-stats">
        <div><dt>Public trades</dt><dd>{entries ? total : "…"}</dd></div>
        <div><dt>Swaps (latest)</dt><dd>{entries ? swaps : "…"}</dd></div>
        <div><dt>Bridges (latest)</dt><dd>{entries ? bridges : "…"}</dd></div>
        <div><dt>Latest trade</dt><dd>{entries?.[0] ? ago(entries[0].blockTime) : "—"}</dd></div>
      </dl>

      {error && <p className="err">{error}</p>}
      {entries === null && !error && <p className="tool-pending"><span className="spinner" /> Loading the feed…</p>}
      {entries?.length === 0 && (
        <p className="feed-empty">
          No public trades yet. Finish a swap or bridge with the agent and press <b>Share on public feed</b> to be first.
        </p>
      )}

      <ol className="feed-rows">
        {entries?.map((e) => {
          const mine = address?.toLowerCase() === e.wallet.toLowerCase();
          return (
            <li key={e.id} className="feed-row">
              <span className={`tag ${e.kind}`}>{e.kind}</span>
              <span className="feed-trade">
                <span className="feed-pair">
                  <b>{feedAmount(e.fromAmount)} {e.fromSymbol}</b> → <b>{feedAmount(e.toAmount)} {e.toSymbol}</b>
                </span>
                <small>
                  {e.kind === "bridge" ? `${chainName(e.fromChainId)} → ${chainName(e.toChainId)}` : chainName(e.chainId)} · via {VIA[e.via]}
                </small>
              </span>
              <span className="feed-meta">
                <a href={explorerAddress(e.chainId, e.wallet)} target="_blank" rel="noreferrer" className="mono">
                  {mine ? "you" : short(e.wallet)}
                </a>
                <a href={explorerTx(e.chainId, e.hash)} target="_blank" rel="noreferrer" className="mono">
                  tx {e.hash.slice(0, 8)}… ↗
                </a>
                <small>{ago(e.blockTime)}</small>
              </span>
              {mine && (
                <button className="btn feed-remove" disabled={removing === e.id} onClick={() => remove(e)}>
                  {removing === e.id ? "Sign…" : "Remove"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
