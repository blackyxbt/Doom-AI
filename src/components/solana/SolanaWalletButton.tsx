"use client";

import { useState } from "react";
import { SOLANA_ENABLED } from "@/lib/solana";
import { walletError } from "@/lib/wallet-errors";
import { useMounted } from "../useWallet";
import { useSolanaWallet } from "./SolanaWallet";

/** The Solana counterpart of WalletButton. Renders nothing unless NEXT_PUBLIC_SOLANA=1. */
export function SolanaWalletButton() {
  const mounted = useMounted();
  if (!SOLANA_ENABLED || !mounted) return null;
  return <SolanaWalletButtonInner />;
}

function SolanaWalletButtonInner() {
  const { wallets, address, wallet, connecting, connect, disconnect } = useSolanaWallet();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();

  if (address) {
    return (
      <button className="chip mono" title={`Disconnect ${wallet?.name ?? "Solana wallet"}`} onClick={() => disconnect()}>
        ◎ {address.slice(0, 4)}…{address.slice(-4)}
      </button>
    );
  }

  return (
    <>
      <button className="chip" onClick={() => (setError(undefined), setOpen(true))}>
        ◎ Solana
      </button>
      {open && (
        <div className="wallet-overlay" onMouseDown={() => !connecting && setOpen(false)}>
          <section aria-modal="true" role="dialog" className="wallet-dialog" onMouseDown={(e) => e.stopPropagation()}>
            <div className="wallet-dialog-head">
              <div>
                <h2>Connect a Solana wallet</h2>
                <p className="muted small">For swaps on Solana. Your EVM wallet stays connected.</p>
              </div>
              <button aria-label="Close" className="wallet-close" disabled={connecting} onClick={() => setOpen(false)}>
                ×
              </button>
            </div>
            <div className="wallet-options">
              {wallets.map((w) => (
                <button
                  key={w.name}
                  className="wallet-option"
                  disabled={connecting}
                  onClick={() =>
                    connect(w)
                      .then(() => setOpen(false))
                      .catch((e) => setError(walletError(e)))
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- wallet-provided data: URI icon */}
                  <img className="wallet-icon" src={w.icon} alt="" width={28} height={28} />
                  <span className="wallet-option-copy">
                    <b>{connecting ? "Connecting…" : w.name}</b>
                    <span className="muted small">Solana mainnet</span>
                  </span>
                  <span aria-hidden="true" className="wallet-option-arrow">→</span>
                </button>
              ))}
            </div>
            {!wallets.length && (
              <p className="wallet-help">
                No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, or open this page in your
                wallet app&apos;s browser.
              </p>
            )}
            {error && <p className="err wallet-error">{error}</p>}
            <p className="wallet-help">Your wallet stays in your control. The agent never receives your keys.</p>
          </section>
        </div>
      )}
    </>
  );
}
