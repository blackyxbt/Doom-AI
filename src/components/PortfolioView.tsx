"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { chainName, DEFAULT_CHAIN_ID, isSupportedChain, SUPPORTED_CHAINS } from "@/lib/chains";
import type { Portfolio } from "@/lib/portfolio";
import { WalletButton } from "./WalletButton";
import { useWallet } from "./useWallet";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 1 ? 4 : 2 });
const amt = (s: string) => {
  const n = Number(s);
  return n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 4 }) : n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
};
const ask = (q: string) => `/agent?q=${encodeURIComponent(q)}`;

export function PortfolioView() {
  const { address, chainId: walletChain } = useWallet();
  // Follows the wallet's network until the visitor picks another chain here.
  const [picked, setPicked] = useState<number>();
  const chainId = picked ?? (isSupportedChain(walletChain) ? walletChain : DEFAULT_CHAIN_ID);
  const [data, setData] = useState<Portfolio | null>(null);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/portfolio?wallet=${address}&chainId=${chainId}`, { cache: "no-store" });
      const json = (await res.json()) as Portfolio & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Couldn't load your portfolio");
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [address, chainId]);

  useEffect(() => {
    const t = setTimeout(() => {
      setData(null);
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  if (!address) {
    return (
      <div className="panel-step">
        <p>Connect a wallet to see what it holds on any supported chain.</p>
        <WalletButton />
      </div>
    );
  }

  return (
    <div className="pf">
      <div className="pf-total">
        <div>
          <label className="muted small pf-chain">
            Total value ·{" "}
            <select aria-label="Chain" value={chainId} onChange={(e) => setPicked(Number(e.target.value))}>
              {SUPPORTED_CHAINS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <span className="pf-total-n">{data ? usd(data.totalUsd) : "…"}</span>
        </div>
        <button className="btn" disabled={loading} onClick={load}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error && <p className="err">{error}</p>}
      {!data && !error && <p className="tool-pending"><span className="spinner" /> Reading balances…</p>}
      {data && data.holdings.length === 0 && (
        <p className="feed-empty">
          Nothing here yet. <Link href={ask(`Swap $20 of ETH for USDC on ${chainName(chainId)}`)}>Make your first trade →</Link>
        </p>
      )}

      {data && data.holdings.length > 0 && (
        <ol className="pf-rows">
          {data.holdings.map((h) => {
            const share = h.valueUsd && data.totalUsd > 0 ? (100 * h.valueUsd) / data.totalUsd : 0;
            return (
              <li key={h.address} className="pf-row">
                <div className="pf-asset">
                  <b>{h.symbol}</b>
                  <small>{h.name}</small>
                </div>
                <div className="pf-amt">
                  <span>{amt(h.amount)}</span>
                  <small>{h.priceUsd ? `@ ${usd(h.priceUsd)}` : "no price"}</small>
                </div>
                <div className="pf-val">
                  <b>{h.valueUsd !== null ? usd(h.valueUsd) : "—"}</b>
                  <span className="pf-bar" aria-hidden="true"><i style={{ width: `${Math.max(share, 1)}%` }} /></span>
                  <small>{share.toFixed(1)}%</small>
                </div>
                <div className="pf-act">
                  <Link className="btn" href={ask(`Buy more ${h.symbol} on ${chainName(chainId)}`)}>Buy</Link>
                  <Link className="btn" href={ask(`Sell all my ${h.symbol} for USDC on ${chainName(chainId)}`)}>Sell</Link>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {data && (
        <p className="muted small">
          Checked {data.checked} tokens listed on {chainName(data.chainId)}. Values use live spot prices; tokens without a price
          aren&apos;t counted in the total.
        </p>
      )}
    </div>
  );
}
