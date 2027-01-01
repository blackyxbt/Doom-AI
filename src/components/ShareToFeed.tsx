"use client";

import Link from "next/link";
import { useState } from "react";
import { useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import type { ExecutionPlan } from "@/lib/agent-tools";
import { publishMessage, type FeedTrade } from "@/lib/feed";
import { walletError } from "@/lib/wallet-errors";

type State = "idle" | "signing" | "posting" | "shared" | "error";

/** Opt-in, per trade: the wallet signs a gasless message and the trade appears on /feed. */
export function ShareToFeed({ plan, chainId, hash }: { plan: ExecutionPlan; chainId: number; hash: string }) {
  const config = useConfig();
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string>();

  async function share() {
    setError(undefined);
    try {
      const trade: FeedTrade = {
        kind: plan.kind === "bridge" ? "bridge" : "swap", // never rendered for plain sends
        fromAmount: plan.from.amount,
        fromSymbol: plan.from.symbol,
        fromChainId: plan.chainId,
        toAmount: plan.to.amount,
        toSymbol: plan.to.symbol,
        toChainId: plan.toChainId,
      };
      const issuedAt = new Date().toISOString();
      setState("signing");
      const signature = await signMessage(config, { message: publishMessage({ chainId, hash, trade, issuedAt }) });

      setState("posting");
      // The RPC behind the API can lag the wallet's by a block or two — retry briefly on "not found".
      for (let attempt = 0; ; attempt++) {
        const res = await fetch("/api/feed", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chainId, hash, issuedAt, signature, trade }),
        });
        if (res.ok) break;
        const { error: msg } = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 404 && attempt < 4) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        throw new Error(msg ?? "Could not publish");
      }
      setState("shared");
    } catch (e) {
      setError(walletError(e));
      setState("error");
    }
  }

  if (state === "shared") {
    return (
      <div className="share share-done">
        ✓ On the public feed. <Link href="/feed">View feed →</Link>
      </div>
    );
  }

  return (
    <div className="share">
      <button className="btn" disabled={state === "signing" || state === "posting"} onClick={share}>
        {state === "signing" ? "Sign in wallet…" : state === "posting" ? "Publishing…" : "Share on public feed"}
      </button>
      <p className="muted small">
        Optional. Shows your wallet address, this trade and its transaction link on the public feed. Your wallet signs
        a message — no gas, and you can remove it later.
      </p>
      {error && <p className="err">{error}</p>}
    </div>
  );
}
