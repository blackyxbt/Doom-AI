import { createPublicClient, decodeFunctionData, encodeFunctionData, getAddress, http, isAddress, parseAbi } from "viem";
import { getChain, NATIVE } from "./chains";
import { UNIVERSAL_ROUTER, type TxRequest } from "./uniswap";

/**
 * IntentRouter: optional on-path forwarder to the Universal Router (contracts/src/IntentRouter.sol).
 * Opt-in via NEXT_PUBLIC_INTENT_ROUTER plus NEXT_PUBLIC_INTENT_ROUTER_CHAIN (the chain it is deployed on).
 * Only native-ETH-input swaps are routed through it: the Trading API's Permit2 flow (ERC20 input) cannot
 * pass through any forwarder.
 */
export const INTENT_ROUTER = (() => {
  const a = process.env.NEXT_PUBLIC_INTENT_ROUTER;
  return a && isAddress(a) ? getAddress(a) : undefined;
})();

export const INTENT_ROUTER_CHAIN = Number(process.env.NEXT_PUBLIC_INTENT_ROUTER_CHAIN) || undefined;

const INTENT_ROUTER_ABI = parseAbi([
  "function execute((address tokenIn,uint256 amountIn,address tokenOut,uint256 minAmountOut,address recipient) s, bytes commands, bytes[] inputs, uint256 deadline) payable returns (uint256)",
  "function UNIVERSAL_ROUTER() view returns (address)",
]);
const UR_ABI = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

let verified: Promise<boolean> | null = null;
/** Confirms on-chain that the configured IntentRouter forwards to the pinned Universal Router. */
function routerIsTrusted(): Promise<boolean> {
  const chain = INTENT_ROUTER_CHAIN ? getChain(INTENT_ROUTER_CHAIN) : undefined;
  const pinned = INTENT_ROUTER_CHAIN ? UNIVERSAL_ROUTER[INTENT_ROUTER_CHAIN] : undefined;
  if (!INTENT_ROUTER || !chain || !pinned) return Promise.resolve(false);
  verified ??= createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0]) })
    .readContract({ address: INTENT_ROUTER, abi: INTENT_ROUTER_ABI, functionName: "UNIVERSAL_ROUTER" })
    .then((ur) => ur.toLowerCase() === pinned.toLowerCase())
    .catch(() => {
      verified = null; // retry on the next swap
      return false;
    });
  return verified;
}

/**
 * Re-targets a Universal Router swap at IntentRouter when eligible; otherwise returns it unchanged.
 * `quote` is the Trading API quote the tx was built from (gives tokens, amounts and slippage).
 */
export async function routeThroughIntentRouter(tx: TxRequest, quote: Record<string, unknown>, recipient: string): Promise<TxRequest> {
  if (!INTENT_ROUTER || tx.chainId !== INTENT_ROUTER_CHAIN || !isAddress(recipient)) return tx;
  const pinned = UNIVERSAL_ROUTER[tx.chainId];
  if (!pinned || tx.to.toLowerCase() !== pinned.toLowerCase()) return tx;

  const q = quote as {
    input?: { token?: string; amount?: string };
    output?: { token?: string; amount?: string };
    slippage?: number;
  };
  if (q.input?.token?.toLowerCase() !== NATIVE || !q.output?.token || !q.input.amount || !q.output.amount) return tx;
  if (BigInt(tx.value) !== BigInt(q.input.amount)) return tx;

  let call;
  try {
    call = decodeFunctionData({ abi: UR_ABI, data: tx.data });
  } catch {
    return tx; // not execute(bytes,bytes[],uint256) — leave it alone
  }
  if (!(await routerIsTrusted())) return tx;

  const slippagePct = Number.isFinite(q.slippage) ? Number(q.slippage) : 0.5;
  const minAmountOut = (BigInt(q.output.amount) * BigInt(Math.floor((100 - slippagePct) * 10_000))) / BigInt(1_000_000);
  const [commands, inputs, deadline] = call.args;

  return {
    to: INTENT_ROUTER,
    chainId: tx.chainId,
    value: tx.value,
    // IntentRouter adds a balance check and sweeps; let the wallet estimate gas.
    data: encodeFunctionData({
      abi: INTENT_ROUTER_ABI,
      functionName: "execute",
      args: [
        {
          tokenIn: NATIVE,
          amountIn: BigInt(q.input.amount),
          tokenOut: getAddress(q.output.token),
          minAmountOut,
          recipient: getAddress(recipient),
        },
        commands,
        inputs,
        deadline,
      ],
    }),
  };
}
