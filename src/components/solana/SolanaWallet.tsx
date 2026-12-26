"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { base58, SOLANA_CHAIN, SOLANA_ENABLED } from "@/lib/solana";

/**
 * Solana wallets via the Wallet Standard (Phantom, Solflare, Backpack and others register themselves on the
 * page). No Solana SDK needed: Jupiter returns ready-to-sign transactions, and wallets sign raw bytes.
 * Entirely separate from wagmi — the EVM wallet connection is never touched.
 */
type StdAccount = { address: string; chains: readonly string[] };
type StdWallet = {
  name: string;
  icon: string;
  chains: readonly string[];
  accounts: readonly StdAccount[];
  features: Record<string, unknown>;
};
type ConnectFeature = { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly StdAccount[] }> };
type DisconnectFeature = { disconnect(): Promise<void> };
type EventsFeature = { on(event: "change", cb: (p: { accounts?: readonly StdAccount[] }) => void): () => void };
type SignAndSendFeature = {
  signAndSendTransaction(
    ...inputs: { account: StdAccount; transaction: Uint8Array; chain: string; options?: { skipPreflight?: boolean } }[]
  ): Promise<readonly { signature: Uint8Array }[]>;
};

const SIGN_AND_SEND = "solana:signAndSendTransaction";
const usable = (w: StdWallet) => w.chains.includes(SOLANA_CHAIN) && SIGN_AND_SEND in w.features && "standard:connect" in w.features;

/** The Wallet Standard app-side registry: wallets announce themselves with events. */
function watchWallets(onChange: (wallets: StdWallet[]) => void) {
  const registered = new Set<StdWallet>();
  const emit = () => onChange([...registered].filter(usable));
  const api = {
    register: (...ws: StdWallet[]) => {
      ws.forEach((w) => registered.add(w));
      emit();
      return () => {
        ws.forEach((w) => registered.delete(w));
        emit();
      };
    },
  };
  const onRegister = (e: Event) => (e as CustomEvent<(a: typeof api) => void>).detail?.(api);
  window.addEventListener("wallet-standard:register-wallet", onRegister);
  window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
  return () => window.removeEventListener("wallet-standard:register-wallet", onRegister);
}

type Ctx = {
  wallets: StdWallet[];
  wallet: StdWallet | null;
  address: string | undefined;
  connecting: boolean;
  connect(w: StdWallet): Promise<void>;
  disconnect(): Promise<void>;
  /** Sign and send a base64-encoded transaction; returns the signature. */
  signAndSend(txBase64: string): Promise<string>;
};

const SolanaCtx = createContext<Ctx | null>(null);
const LAST = "doom.solana.wallet";

export function SolanaWalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<StdWallet[]>([]);
  const [wallet, setWallet] = useState<StdWallet | null>(null);
  const [account, setAccount] = useState<StdAccount | null>(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => (SOLANA_ENABLED ? watchWallets(setWallets) : undefined), []);

  const connect = useCallback(async (w: StdWallet, silent = false) => {
    setConnecting(true);
    try {
      const { accounts } = await (w.features["standard:connect"] as ConnectFeature).connect(silent ? { silent: true } : undefined);
      const acct = accounts.find((a) => a.chains.includes(SOLANA_CHAIN)) ?? accounts[0];
      if (!acct) throw new Error("The wallet didn't share a Solana account");
      setWallet(w);
      setAccount(acct);
      try {
        localStorage.setItem(LAST, w.name);
      } catch {}
    } finally {
      setConnecting(false);
    }
  }, []);

  // Reconnect silently to the wallet used last time, if it's installed.
  useEffect(() => {
    if (wallet) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST);
    } catch {}
    const w = last ? wallets.find((x) => x.name === last) : undefined;
    if (!w) return;
    const t = setTimeout(() => connect(w, true).catch(() => {}), 0);
    return () => clearTimeout(t);
  }, [wallets, wallet, connect]);

  // Follow account switches inside the wallet.
  useEffect(() => {
    const events = wallet?.features["standard:events"] as EventsFeature | undefined;
    if (!events) return;
    return events.on("change", ({ accounts }) => {
      if (!accounts) return;
      setAccount(accounts.find((a) => a.chains.includes(SOLANA_CHAIN)) ?? null);
    });
  }, [wallet]);

  const disconnect = useCallback(async () => {
    await (wallet?.features["standard:disconnect"] as DisconnectFeature | undefined)?.disconnect().catch(() => {});
    setWallet(null);
    setAccount(null);
    try {
      localStorage.removeItem(LAST);
    } catch {}
  }, [wallet]);

  const signAndSend = useCallback(
    async (txBase64: string) => {
      if (!wallet || !account) throw new Error("Connect a Solana wallet first");
      const bytes = Uint8Array.from(atob(txBase64), (c) => c.charCodeAt(0));
      const [out] = await (wallet.features[SIGN_AND_SEND] as SignAndSendFeature).signAndSendTransaction({
        account,
        transaction: bytes,
        chain: SOLANA_CHAIN,
      });
      return base58(out.signature);
    },
    [wallet, account],
  );

  const value = useMemo<Ctx>(
    () => ({ wallets, wallet, address: account?.address, connecting, connect: (w) => connect(w), disconnect, signAndSend }),
    [wallets, wallet, account, connecting, connect, disconnect, signAndSend],
  );
  return <SolanaCtx.Provider value={value}>{children}</SolanaCtx.Provider>;
}

export function useSolanaWallet(): Ctx {
  const ctx = useContext(SolanaCtx);
  if (!ctx) throw new Error("useSolanaWallet outside SolanaWalletProvider");
  return ctx;
}
