/**
 * Perpetual futures via Lighter. The agent only prepares the order; the user's
 * browser signs it with a Lighter API key derived from their own wallet signature and sends it straight
 * to Lighter. Margin is USDG deposited from the user's wallet. Shared by the server (sizing) and browser.
 *
 * Constants verified against the live API / contract (Nov 2026):
 *  - REST https://api.rh.lighter.xyz, Lighter chain id 466324
 *  - deposit contract 0x94bAB969…AfFF9d → deposit(address,uint16,uint8,uint256); USDG asset 3; route 0 = perps
 */
export const LIGHTER = {
  api: "https://api.rh.lighter.xyz",
  chainId: 466324,
  /** EVM chain holding the deposit contract and USDG margin token (Robinhood Chain). */
  depositChainId: 4663,
  contract: "0x94bAB9693Ba2f6358507eFfcbd372b0660AFfF9d" as const,
  usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const,
  usdgAssetIndex: 3,
  perpsRoute: 0,
  /** API key slot the agent registers per user (0–3 and 157 are reserved for Lighter's own apps). */
  apiKeyIndex: 37,
  minDepositUsdg: 1,
  /** Market orders are IOC limit orders at this worst price vs. the last trade. */
  slippage: 0.01,
  tx: { changePubKey: 8, createOrder: 14, updateLeverage: 20 },
} as const;

export type PerpMarket = {
  symbol: string;
  marketId: number;
  sizeDecimals: number;
  priceDecimals: number;
  minBase: number;
  minQuote: number;
  lastPrice: number;
  maxLeverage: number;
};

export type PerpPlan = {
  action: "open" | "close";
  market: PerpMarket;
  side: "long" | "short";
  leverage: number; // open only
  marginUsd: number; // open only
  notionalUsd: number;
  size: string; // base units, display (e.g. "0.00128" BTC)
  sizeInt: string; // size × 10^sizeDecimals
  worstPriceInt: string; // limit price × 10^priceDecimals for the IOC market order
  worstPrice: number;
  account: { index: number | null; collateral: number }; // Lighter account, if it exists yet
  depositUsdg: number; // USDG to deposit first (0 if enough collateral)
  warnings: string[];
};

export const toInt = (v: number, decimals: number) => Math.round(v * 10 ** decimals).toString();
