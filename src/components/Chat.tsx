"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import type { ExecutionPlan, TokenView } from "@/lib/agent-tools";
import type { PerpPlan } from "@/lib/perps";
import { SOLANA_ENABLED, type SolSwapPlan, type SolToken } from "@/lib/solana";
import { PerpCard } from "./PerpCard";
import { PlanCard } from "./PlanCard";
import { SolanaSwapCard } from "./solana/SolanaSwapCard";
import { useSolanaWallet } from "./solana/SolanaWallet";
import { useWallet } from "./useWallet";

const EXAMPLES = [
  "Swap 0.05 ETH for USDC on Base",
  "Buy $25 of ARB with USDC on Arbitrum",
  "Sell all my POL for USDC on Polygon",
  "Bridge 0.1 ETH from Optimism to Base",
  "Send $5 of USDC to 0x… on Arbitrum",
  "Bridge 50 USDC from Arbitrum and swap it into AVAX on Avalanche",
  "Open BTC 5x with $20 margin",
  ...(SOLANA_ENABLED ? ["Swap 0.1 SOL for JUP on Solana"] : []),
];

const TOOL_LABEL: Record<string, string> = {
  find_token: "Looking up token",
  get_balances: "Checking balances",
  quote_swap: "Getting swap quote",
  quote_bridge: "Finding bridge route",
  send_tokens: "Preparing transfer",
  perp_order: "Preparing futures order",
  solana_find_token: "Looking up Solana token",
  solana_balances: "Checking Solana balances",
  solana_quote_swap: "Getting Jupiter quote",
};

type ToolOut = { plan?: ExecutionPlan; perp?: PerpPlan; solPlan?: SolSwapPlan; error?: string; candidates?: (TokenView | SolToken)[] };

export function Chat() {
  const { address, chainId } = useWallet();
  const { address: solanaWallet } = useSolanaWallet();
  const [input, setInput] = useState("");

  // /agent?q=… (e.g. from the portfolio's Buy / Sell) pre-fills the box — the user still reviews and sends.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (!q) return;
    const t = setTimeout(() => setInput(q.slice(0, 300)), 0);
    return () => clearTimeout(t);
  }, []);
  const { messages, sendMessage, status, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const endRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = (text: string) => {
    if (!text.trim() || busy) return;
    sendMessage({ text }, { body: { wallet: address, chainId, ...(SOLANA_ENABLED && solanaWallet ? { solanaWallet } : {}) } });
    setInput("");
  };

  return (
    <div className="chat">
      <div className="thread">
        {messages.length === 0 && (
          <div className="empty">
            <h1>Trade by typing.</h1>
            <p className="muted">
              Swap on 20+ chains, move funds between them or open a futures position. Just say what you want. You
              review and sign every transaction in your own wallet.
            </p>
            <div className="examples">
              {EXAMPLES.map((e) => (
                <button key={e} className="chip" onClick={() => send(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m: UIMessage) => (
          <div key={m.id} className={`msg ${m.role}`}>
            {m.parts.map((part, i) => {
              const key = `${m.id}-${i}`;
              if (part.type === "text") return <div key={key} className="text">{part.text}</div>;
              if (!isToolUIPart(part)) return null;
              const name = getToolName(part);

              if (part.state === "output-available") {
                const out = part.output as ToolOut;
                if (out?.perp) return <PerpCard key={key} plan={out.perp} />;
                if (out?.solPlan)
                  return <SolanaSwapCard key={key} plan={out.solPlan} onRequote={() => send("Refresh that Solana quote with current prices.")} />;
                if (out?.plan)
                  return (
                    <PlanCard key={key} plan={out.plan} onRequote={() => send("Refresh that quote with current prices.")} />
                  );
                if (out?.candidates?.length)
                  return (
                    <div key={key} className="candidates">
                      {out.candidates.map((c) => {
                        const id = "mint" in c ? c.mint : c.address;
                        return (
                          <button key={id} className="chip" onClick={() => send(`Use ${c.symbol} at ${id}`)}>
                            <b>{c.symbol}</b> {c.name} <span className="mono muted">{id.slice(0, 8)}…</span>
                            {"mint" in c && (c.verified ? " ✓" : " · unverified")}
                          </button>
                        );
                      })}
                    </div>
                  );
                return null;
              }
              if (part.state === "output-error") return <div key={key} className="err small">{part.errorText}</div>;
              return (
                <div key={key} className="tool-pending">
                  <span className="spinner" /> {TOOL_LABEL[name] ?? name}…
                </div>
              );
            })}
          </div>
        ))}
        {status === "submitted" && (
          <div className="tool-pending">
            <span className="spinner" /> Thinking…
          </div>
        )}
        {error && <div className="err">{error.message || "Something went wrong — try again."}</div>}
        <div ref={endRef} />
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={address ? "e.g. swap 100 USDC for ETH on Base" : "Connect a wallet, then tell me what to trade"}
          autoFocus
        />
        <button className="btn-primary" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
