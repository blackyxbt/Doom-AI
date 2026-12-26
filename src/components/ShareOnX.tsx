import type { ExecutionPlan } from "@/lib/agent-tools";
import { SITE_NAME, SITE_URL } from "@/lib/site";

/** Opens X with a ready-to-post trade card. The card image itself is built from on-chain data. */
export function ShareOnX({ plan, chainId, hash }: { plan: ExecutionPlan; chainId: number; hash: string }) {
  const verb = plan.kind === "bridge" ? "Bridged" : "Swapped";
  const text = `${verb} ${plan.from.amount} ${plan.from.symbol} → ${plan.to.symbol} with ${SITE_NAME} by typing one sentence.`;
  const url = `${SITE_URL}/t/${chainId}/${hash}`;
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return (
    <a className="btn btn-default share-x" href={intent} target="_blank" rel="noreferrer">
      Share on 𝕏
    </a>
  );
}
