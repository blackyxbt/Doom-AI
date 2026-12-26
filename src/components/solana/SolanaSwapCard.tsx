"use client";

import { useState } from "react";
import { solscanTx, type SolSwapPlan } from "@/lib/solana";
import { walletError } from "@/lib/wallet-errors";
import { useSolanaWallet } from "./SolanaWallet";

type Step = "idle" | "building" | "signing" | "confirming" | "done" | "error";

const num = (s: string) => {
  const n = Number(s);
  return n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 4 }) : n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
};

/** A Solana swap card: Jupiter builds the transaction, the user's Solana wallet signs and sends it. */
export function SolanaSwapCard({ plan, onRequote }: { plan: SolSwapPlan; onRequote: () => void }) {
  const { address, signAndSend } = useSolanaWallet();
  const [step, setStep] = useState<Step>("idle");
  const [sig, setSig] = useState<string>();
  const [error, setError] = useState<string>();

  async function execute() {
    if (!address) return setError("Connect your Solana wallet first (the ◎ Solana button).");
    setError(undefined);
    try {
      setStep("building");
      const res = await fetch("/api/solana/swap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ user: address, quote: plan.quote }),
      });
      const json = (await res.json()) as { tx?: string; error?: string };
      if (!json.tx) throw new Error(json.error ?? "Couldn't build the swap — the quote may have expired");

      setStep("signing");
      const signature = await signAndSend(json.tx);
      setSig(signature);

      setStep("confirming");
      for (let i = 0; i < 45; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const s = (await (await fetch(`/api/solana/status?sig=${signature}`)).json()) as { status?: string };
        if (s.status === "confirmed") return setStep("done");
        if (s.status === "failed") throw new Error("The swap failed on-chain (often slippage) — nothing was swapped. Try a fresh quote.");
      }
      throw new Error("Still unconfirmed after 90 seconds — check the transaction on Solscan.");
    } catch (e) {
      setError(walletError(e));
      setStep("error");
    }
  }

  const label: Record<Step, string> = {
    idle: "Swap",
    building: "Preparing…",
    signing: "Confirm in your wallet…",
    confirming: "Confirming on Solana…",
    done: "Swapped ✓",
    error: "Try again",
  };
  const busy = step === "building" || step === "signing" || step === "confirming";

  return (
    <div className="card">
      <div className="card-head">
        <span className="tag">SWAP · SOLANA</span>
        <span className="muted">Jupiter{plan.route ? ` · ${plan.route}` : ""}</span>
      </div>
      <div className="legs">
        <div className="leg">
          <span className="muted small">You pay</span>
          <b className="amount">{num(plan.from.amount)} {plan.from.symbol}</b>
          <span className="muted small mono">{plan.from.verified ? "✓ verified" : `${plan.from.mint.slice(0, 6)}…`}</span>
        </div>
        <div className="arrow">→</div>
        <div className="leg">
          <span className="muted small">You get ≈</span>
          <b className="amount">{num(plan.to.amount)} {plan.to.symbol}</b>
          <span className="muted small mono">
            {plan.to.verified ? "✓ verified" : "unverified"} · {plan.to.mint.slice(0, 6)}…{plan.to.mint.slice(-4)}
          </span>
        </div>
      </div>
      <dl className="facts">
        <dt>Min received</dt>
        <dd>{num(plan.to.minAmount)} {plan.to.symbol}</dd>
        <dt>Price impact</dt>
        <dd>{plan.priceImpactPct.toFixed(2)}%</dd>
        {plan.valueUsd !== null && (
          <>
            <dt>Value</dt>
            <dd>≈ ${plan.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}</dd>
          </>
        )}
        <dt>Platform fee</dt>
        <dd>0%</dd>
      </dl>
      {plan.warnings.map((w) => (
        <div key={w} className="warn">{w}</div>
      ))}

      {step !== "done" && (
        <div className="actions">
          <button className="btn-primary" disabled={busy} onClick={execute}>
            {label[step]}
          </button>
          {!busy && (
            <button className="btn" onClick={onRequote}>
              Refresh quote
            </button>
          )}
        </div>
      )}
      {error && <div className="err">{error}</div>}
      {sig && (
        <p className="small">
          {step === "done" ? "✓ Swapped. " : ""}
          <a href={solscanTx(sig)} target="_blank" rel="noreferrer" className="mono">
            {sig.slice(0, 10)}… on Solscan ↗
          </a>
        </p>
      )}
    </div>
  );
}
