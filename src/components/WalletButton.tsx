"use client";

import { useState } from "react";
import { useConnect, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { chainName, DEFAULT_CHAIN_ID, isSupportedChain, SUPPORTED_CHAINS } from "@/lib/chains";
import { walletError } from "@/lib/wallet-errors";
import { useWallet } from "./useWallet";

export function WalletButton() {
  const [showWallets, setShowWallets] = useState(false);
  const { address, chainId, isConnected } = useWallet();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();

  if (!isConnected) {
    return (
      <>
        <button
          className="btn-primary"
          onClick={() => {
            connect.reset();
            setShowWallets(true);
          }}
        >
          Connect wallet
        </button>

        {showWallets && (
          <div className="wallet-overlay" onMouseDown={() => !connect.isPending && setShowWallets(false)}>
            <section
              aria-labelledby="wallet-dialog-title"
              aria-modal="true"
              className="wallet-dialog"
              onMouseDown={(event) => event.stopPropagation()}
              role="dialog"
            >
              <div className="wallet-dialog-head">
                <div>
                  <h2 id="wallet-dialog-title">Connect a wallet</h2>
                  <p className="muted small">Choose a browser wallet. You can switch chains at any time.</p>
                </div>
                <button
                  aria-label="Close wallet dialog"
                  className="wallet-close"
                  disabled={connect.isPending}
                  onClick={() => setShowWallets(false)}
                >
                  ×
                </button>
              </div>

              <div className="wallet-options">
                {connectors.map((connector) => {
                  const wc = connector.type === "walletConnect";
                  return (
                    <button
                      className="wallet-option"
                      disabled={connect.isPending}
                      key={connector.uid}
                      onClick={() => {
                        // WalletConnect opens its own QR / wallet picker — get our dialog out of its way.
                        if (wc) setShowWallets(false);
                        connect.mutate({ connector }, { onSuccess: () => setShowWallets(false) });
                      }}
                    >
                      <span aria-hidden="true" className="wallet-icon">{wc ? "QR" : "W"}</span>
                      <span className="wallet-option-copy">
                        <b>{connect.isPending ? "Connecting…" : wc ? "WalletConnect" : connector.name}</b>
                        <span className="muted small">
                          {wc ? "Scan with a phone wallet, or open one on this device" : "Browser extension or wallet app browser"}
                        </span>
                      </span>
                      <span aria-hidden="true" className="wallet-option-arrow">→</span>
                    </button>
                  );
                })}
              </div>

              {!connectors.length && (
                <p className="wallet-help">No browser wallet connector is available in this browser.</p>
              )}
              {connect.error && <p className="err wallet-error">{walletError(connect.error)}</p>}
              <p className="wallet-help">Your wallet stays in your control. The agent never receives your keys.</p>
            </section>
          </div>
        )}
      </>
    );
  }

  const supported = isSupportedChain(chainId);
  return (
    <div className="wallet-connected">
      <label className={`chip chain-pick${supported ? "" : " chip-warn"}`} title="Wallet network">
        <span className="dot" />
        <select
          aria-label="Wallet network"
          disabled={switchChain.isPending}
          value={supported ? chainId : ""}
          onChange={(e) => switchChain.mutate({ chainId: Number(e.target.value) as never })}
        >
          {!supported && <option value="">{chainName(chainId ?? 0)} · unsupported</option>}
          {SUPPORTED_CHAINS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {!supported && (
          <button type="button" className="chain-fix" onClick={() => switchChain.mutate({ chainId: DEFAULT_CHAIN_ID })}>
            switch
          </button>
        )}
      </label>
      <button
        className="chip mono"
        disabled={disconnect.isPending}
        title="Disconnect wallet"
        onClick={() => disconnect.mutate()}
      >
        {address?.slice(0, 6)}…{address?.slice(-4)}
      </button>
      {switchChain.error && <span className="err small">{switchChain.error.message}</span>}
    </div>
  );
}
