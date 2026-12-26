// Fetches a real ETH-input route from the Uniswap Trading API and prints env vars for the fork test.
//
//   CHAIN_ID=<chain id> node script/fetch-uniswap-calldata.mjs <tokenOut> [amountInWei] [swapper]
//
// Reads UNISWAP_API_KEY from the environment or ../.env. Output is shell `export` lines.
import { readFileSync } from "node:fs";

const env = (k) => {
  if (process.env[k]) return process.env[k];
  try {
    const line = readFileSync(new URL("../../.env", import.meta.url), "utf8").split(/\r?\n/).find((l) => l.startsWith(`${k}=`));
    return line?.slice(k.length + 1).trim();
  } catch {
    return undefined;
  }
};

const KEY = env("UNISWAP_API_KEY");
if (!KEY) throw new Error("UNISWAP_API_KEY not set");

const CHAIN = Number(env("CHAIN_ID") ?? 1);
const tokenOut = process.argv[2];
if (!tokenOut) throw new Error("usage: fetch-uniswap-calldata.mjs <tokenOut> [amountInWei] [swapper]");
const amount = process.argv[3] ?? "10000000000000000"; // 0.01 ETH
const swapper = process.argv[4] ?? "0x1111111111111111111111111111111111111111";

const call = async (path, body) => {
  const res = await fetch(`https://trade-api.gateway.uniswap.org/v1${path}`, {
    method: "POST",
    headers: { "x-api-key": KEY, "x-universal-router-version": "2.1.2", "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${path} ${res.status}: ${JSON.stringify(json)}`);
  return json;
};

const q = await call("/quote", {
  swapper,
  tokenIn: "0x0000000000000000000000000000000000000000",
  tokenOut,
  tokenInChainId: CHAIN,
  tokenOutChainId: CHAIN,
  amount,
  type: "EXACT_INPUT",
  protocols: ["V2", "V3", "V4"],
  routingPreference: "BEST_PRICE",
  autoSlippage: "DEFAULT",
});
const s = await call("/swap", { quote: q.quote, simulateTransaction: false });

const out = BigInt(q.quote.output.amount);
const slippagePct = Number(q.quote.slippage ?? 0.5);
const minOut = (out * BigInt(Math.floor((100 - slippagePct) * 10_000))) / 1_000_000n;

console.error(`# route: ${q.routing}, out ${out}, slippage ${slippagePct}%, to ${s.swap.to}`);
console.log(`export UNI_CALLDATA=${s.swap.data}`);
console.log(`export UNI_TOKEN_OUT=${tokenOut}`);
console.log(`export UNI_AMOUNT_IN=${amount}`);
console.log(`export UNI_MIN_OUT=${minOut}`);
console.log(`export UNI_SWAPPER=${swapper}`);
