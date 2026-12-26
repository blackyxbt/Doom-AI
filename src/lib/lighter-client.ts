"use client";

import { keccak256, toHex } from "viem";
import { LIGHTER } from "./perps";

/**
 * Browser-side Lighter signer. Uses Lighter's official web WASM signer (lighter-go v1.0.12,
 * public/lighter/lighter-signer-web.wasm, sha256 95c9dd38…c5ae) with Go 1.25.5's wasm_exec.js.
 * The trading key is derived from a wallet signature, lives only in this tab (sessionStorage), and is
 * registered on the user's Lighter account with their wallet's approval. The agent's server never sees it.
 */
type SignerResult = { error?: string; txInfo?: string; txHash?: string; pk?: string; prv?: string; body?: string };
type SignerFn = (...args: unknown[]) => () => Promise<SignerResult>;
type G = typeof globalThis & { Go?: new () => { importObject: WebAssembly.Imports; run(i: WebAssembly.Instance): Promise<void> } } & Record<string, unknown>;

let loading: Promise<void> | null = null;

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    if ((globalThis as G).Go) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Couldn't load the Lighter signer"));
    document.head.appendChild(s);
  });
}

export function loadSigner(): Promise<void> {
  loading ??= (async () => {
    await loadScript("/lighter/wasm_exec.js");
    const g = globalThis as G;
    const go = new g.Go!();
    const res = await fetch("/lighter/lighter-signer-web.wasm");
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), go.importObject);
    void go.run(instance); // the Go runtime keeps running; don't await
    for (let i = 0; i < 100 && typeof g._signCreateOrder !== "function"; i++) await new Promise((r) => setTimeout(r, 20));
    if (typeof g._signCreateOrder !== "function") throw new Error("Lighter signer didn't start");
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

async function call(fn: string, ...args: unknown[]): Promise<SignerResult> {
  await loadSigner();
  const f = (globalThis as G)[fn] as SignerFn | undefined;
  if (typeof f !== "function") throw new Error(`Lighter signer is missing ${fn}`);
  const r = await f(...args)();
  if (r?.error) throw new Error(`Lighter: ${r.error}`);
  return r;
}

// ---- REST ---------------------------------------------------------------------------------------

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(`${LIGHTER.api}${path}`, { cache: "no-store" });
  return (await r.json()) as T;
}

export async function nextNonce(account: number, keyIndex: number = LIGHTER.apiKeyIndex): Promise<number> {
  const j = await getJson<{ nonce?: number }>(`/api/v1/nextNonce?account_index=${account}&api_key_index=${keyIndex}`);
  if (typeof j.nonce !== "number") throw new Error("Couldn't read your Lighter nonce");
  return j.nonce;
}

async function registeredKey(account: number): Promise<string | null> {
  const j = await getJson<{ api_keys?: { api_key_index: number; public_key: string }[] }>(
    `/api/v1/apikeys?account_index=${account}&api_key_index=${LIGHTER.apiKeyIndex}`,
  );
  return j.api_keys?.find((k) => k.api_key_index === LIGHTER.apiKeyIndex)?.public_key?.toLowerCase() ?? null;
}

export async function sendTx(txType: number, txInfo: string): Promise<string> {
  const body = new URLSearchParams({ tx_type: String(txType), tx_info: txInfo });
  const r = await fetch(`${LIGHTER.api}/api/v1/sendTx`, { method: "POST", body });
  const j = (await r.json().catch(() => ({}))) as { code?: number; message?: string; tx_hash?: string };
  if (j.code !== 200) throw new Error(`Lighter rejected the transaction: ${j.message ?? r.status}`);
  return j.tx_hash ?? "";
}

export async function findAccount(l1: string): Promise<{ index: number; collateral: number } | null> {
  const j = await getJson<{ sub_accounts?: { index: number; collateral: string; account_type: number }[] }>(
    `/api/v1/accountsByL1Address?l1_address=${l1}`,
  );
  const a = j.sub_accounts?.find((x) => x.account_type === 0) ?? j.sub_accounts?.[0];
  return a ? { index: a.index, collateral: Number(a.collateral || 0) } : null;
}

export type LivePosition = { size: number; sign: number; entry: number; liquidation: number; pnl: number };

export async function position(account: number, marketId: number): Promise<LivePosition | null> {
  const j = await getJson<{ accounts?: { positions?: { market_id: number; sign: number; position: string; avg_entry_price: string; liquidation_price: string; unrealized_pnl: string }[] }[] }>(
    `/api/v1/account?by=index&value=${account}`,
  );
  const p = j.accounts?.[0]?.positions?.find((x) => x.market_id === marketId);
  if (!p || Number(p.position) === 0) return null;
  return { size: Number(p.position), sign: p.sign, entry: Number(p.avg_entry_price), liquidation: Number(p.liquidation_price), pnl: Number(p.unrealized_pnl) };
}

// ---- trading key --------------------------------------------------------------------------------

const keyStore = (account: number) => `doom.lighter.${LIGHTER.chainId}.${account}.${LIGHTER.apiKeyIndex}`;

export const keyMessage = (account: number) =>
  ["Doom AI - create my Lighter trading key", `Lighter account: ${account}`, "This signature does not move any funds."].join("\n");

/**
 * Makes sure this tab holds a trading key registered on the account. Costs up to two wallet signatures the
 * first time (derive the key, then authorise it on Lighter); later trades in the same tab need none.
 */
export async function ensureTradingKey(account: number, sign: (message: string) => Promise<string>, onStatus?: (s: string) => void) {
  const onChain = await registeredKey(account);
  const cached = sessionStorage.getItem(keyStore(account));
  if (cached) {
    const c = await call("_createClientByPrv", cached, LIGHTER.chainId, account, 0, LIGHTER.apiKeyIndex);
    if (c.pk?.toLowerCase() === onChain) return;
  }

  onStatus?.("Sign to create your trading key…");
  const seed = keccak256(toHex(await sign(keyMessage(account))));
  const nonce = await nextNonce(account);
  const c = await call("_createClient", seed, LIGHTER.chainId, account, nonce, LIGHTER.apiKeyIndex);
  if (!c.pk || !c.prv) throw new Error("Couldn't create a Lighter trading key");
  sessionStorage.setItem(keyStore(account), c.prv);
  if (c.pk.toLowerCase() === onChain) return; // same wallet signature → same key, already registered

  if (!c.body) throw new Error("Lighter didn't return the key-authorisation message");
  onStatus?.("Sign to authorise the key on Lighter…");
  const l1Sig = await sign(c.body);
  const tx = await call("_signChangePubKey", account, l1Sig, nonce, LIGHTER.apiKeyIndex);
  await sendTx(LIGHTER.tx.changePubKey, tx.txInfo!);

  onStatus?.("Waiting for Lighter to activate the key…");
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    if ((await registeredKey(account)) === c.pk.toLowerCase()) return;
  }
  throw new Error("Lighter hasn't activated the trading key yet — try again in a minute");
}

export async function signUpdateLeverage(account: number, marketId: number, leverage: number, nonce: number) {
  const imf = Math.round(10_000 / leverage); // initial margin fraction, basis points of 10,000
  const tx = await call("_signUpdateLeverage", account, marketId, imf, 0 /* cross margin */, nonce);
  return tx.txInfo!;
}

export async function signMarketOrder(p: {
  account: number;
  marketId: number;
  sizeInt: string;
  worstPriceInt: string;
  isAsk: boolean;
  reduceOnly: boolean;
  nonce: number;
}) {
  const clientOrderIndex = Date.now() % 2 ** 47;
  const tx = await call(
    "_signCreateOrder",
    p.account, p.marketId, clientOrderIndex, p.sizeInt, p.worstPriceInt,
    p.isAsk ? 1 : 0, 1 /* market */, 0 /* IOC */, p.reduceOnly ? 1 : 0, "0" /* trigger */, 0 /* expiry: IOC */, p.nonce,
  );
  return tx.txInfo!;
}
