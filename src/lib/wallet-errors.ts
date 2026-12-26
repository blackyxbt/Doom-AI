/**
 * Human-readable wallet error. viem collapses unrecognised wallet errors into "An unknown RPC error
 * occurred." — append what the wallet actually said (and its code) so failures can be diagnosed.
 */
export function walletError(e: unknown): string {
  type E = { shortMessage?: string; details?: string; message?: string; code?: number; cause?: unknown };
  const err = (e ?? {}) as E;
  const short = err.shortMessage ?? err.message ?? "Something went wrong";
  if (/user rejected|denied/i.test(short)) return "You cancelled the request in your wallet.";

  let code = err.code;
  for (let c = err.cause as E | undefined; c && code === undefined; c = c.cause as E | undefined) code = c.code;
  const details = err.details && !short.includes(err.details) ? err.details : "";
  if (/unknown rpc error|internal error/i.test(short) && (details || code !== undefined)) {
    return `${short} Your wallet said: ${details || "no details"}${code !== undefined ? ` (code ${code})` : ""}`;
  }
  return short;
}
