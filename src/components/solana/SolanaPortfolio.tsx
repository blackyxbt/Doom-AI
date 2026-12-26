"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SOLANA_ENABLED, solscanAccount, type SolPortfolio as Portfolio } from "@/lib/solana";
import { useMounted } from "../useWallet";
import { useSolanaWallet } from "./SolanaWallet";
import { SolanaWalletButton } from "./SolanaWalletButton";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 1 ? 4 : 2 });
const amt = (s: string) => {
  const n = Number(s);
  return n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 4 }) : n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
};
const ask = (q: string) => `/agent?q=${encodeURIComponent(q)}`;

/** The Solana section of /portfolio. Renders nothing unless NEXT_PUBLIC_SOLANA=1. */
export function SolanaPortfolio() {
  const mounted = useMounted();
  if (!SOLANA_ENABLED || !mounted) return null;
  return <SolanaPortfolioInner />;
}

function SolanaPortfolioInner() {
  const { address } = useSolanaWallet();
  const [data, setData] = useState<Portfolio | null>(null);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/solana/portfolio?wallet=${address}`, { cache: "no-store" });
      const json = (await res.json()) as Portfolio & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Couldn't load Solana balances");
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [address]);

  useEffect(() => {
    const t = setTimeout(() => {
      setData(null);
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="pf sol-pf">
      <h2 className="sec-title sol-title">◎ Solana</h2>
      {!address ? (
        <div className="panel-step">
          <p>Connect a Solana wallet to see your SOL, tokens and xStocks here.</p>
          <SolanaWalletButton />
        </div>
      ) : (
        <>
          <div className="pf-total">
            <div>
              <span className="muted small">
                Total value · <a href={solscanAccount(address)} target="_blank" rel="noreferrer" className="mono">{address.slice(0, 4)}…{address.slice(-4)}</a>
              </span>
              <span className="pf-total-n">{data ? usd(data.totalUsd) : "…"}</span>
            </div>
            <button className="btn" disabled={loading} onClick={load}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
          {error && <p className="err">{error}</p>}
          {!data && !error && <p className="tool-pending"><span className="spinner" /> Reading Solana balances…</p>}
          {data && data.holdings.length === 0 && (
            <p className="feed-empty">
              Nothing here yet. <Link href={ask("Swap 0.1 SOL for USDC on Solana")}>Make a Solana swap →</Link>
            </p>
          )}
          {data && data.holdings.length > 0 && (
            <ol className="pf-rows">
              {data.holdings.map((h) => {
                const share = h.valueUsd && data.totalUsd > 0 ? (100 * h.valueUsd) / data.totalUsd : 0;
                return (
                  <li key={h.mint} className="pf-row">
                    <span className="pf-asset">
                      <b>{h.symbol}</b>
                      <small>{h.name}</small>
                    </span>
                    <span className="pf-amt">
                      <span>{amt(h.amount)}</span>
                      <small>{h.priceUsd ? usd(h.priceUsd) : "no price"}</small>
                    </span>
                    <span className="pf-val">
                      <span>{h.valueUsd !== null ? usd(h.valueUsd) : "—"}</span>
                      <span className="pf-bar"><i style={{ width: `${share}%` }} /></span>
                    </span>
                    <span className="pf-act">
                      <Link className="btn" href={ask(`Buy $10 of ${h.symbol} with SOL on Solana`)}>Buy</Link>
                      {h.symbol !== "SOL" && <Link className="btn" href={ask(`Sell all my ${h.symbol} for SOL on Solana`)}>Sell</Link>}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
