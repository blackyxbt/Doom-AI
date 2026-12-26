"use client";

import { useSyncExternalStore } from "react";
import { useConnection } from "wagmi";

const subscribe = () => () => {};

/** false during server render and the hydration pass, true afterwards. */
export function useMounted() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

/**
 * Wallet connection as the UI should render it. Reads as disconnected until the page has hydrated, so the
 * first browser render matches the server HTML even when a wallet session is restored from storage
 * (otherwise React throws hydration error #418 for returning users).
 */
export function useWallet(): { address: `0x${string}` | undefined; chainId: number | undefined; isConnected: boolean } {
  const c = useConnection();
  const mounted = useMounted();
  return mounted
    ? { address: c.address, chainId: c.chainId, isConnected: c.isConnected }
    : { address: undefined, chainId: undefined, isConnected: false };
}
