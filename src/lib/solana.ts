/**
 * Solana support — shared by the browser and the server. Everything Solana lives behind this flag and in its
 * own files (solana-*.ts, components/solana/*, api/solana/*), so the Robinhood Chain / EVM paths are untouched.
 * Turn it on with NEXT_PUBLIC_SOLANA=1.
 */
export const SOLANA_ENABLED = process.env.NEXT_PUBLIC_SOLANA === "1";

export const SOLANA_CHAIN = "solana:mainnet" as const;
export const SOL_MINT = "So11111111111111111111111111111111111111112"; // wrapped SOL; Jupiter treats it as native SOL
export const SOL_DECIMALS = 9;

/** A Solana address or mint: base58, 32–44 characters. */
export const isSolAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Base58-encode bytes (wallets return transaction signatures as raw bytes). */
export function base58(bytes: Uint8Array): string {
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (const byte of bytes) {
    if (byte !== 0) break;
    out += "1";
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (a: string) => `https://solscan.io/account/${a}`;

export type SolToken = { mint: string; symbol: string; name: string; decimals: number; icon?: string; verified: boolean };

/** What the UI renders as a Solana swap card. Amounts are formatted for display. */
export type SolSwapPlan = {
  provider: "Jupiter";
  from: SolToken & { amount: string };
  to: SolToken & { amount: string; minAmount: string };
  priceImpactPct: number;
  valueUsd: number | null;
  route: string; // e.g. "Whirlpool → Raydium"
  warnings: string[];
  /** Jupiter's quote, sent back to /api/solana/swap to build the transaction for the user's wallet. */
  quote: Record<string, unknown>;
};

export type SolHolding = { mint: string; symbol: string; name: string; icon?: string; amount: string; priceUsd: number | null; valueUsd: number | null };
export type SolPortfolio = { wallet: string; totalUsd: number; holdings: SolHolding[] };
