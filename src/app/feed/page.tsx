import type { Metadata } from "next";
import Link from "next/link";
import { FeedList } from "@/components/FeedList";
import { Window } from "@/components/Window";

export const metadata: Metadata = {
  title: "Public feed",
  description: "Swaps and bridges made through the agent, published by the traders who chose to share them.",
};

export default function FeedPage() {
  return (
    <main className="app-page">
      <Window title="Public feed — trades.log" className="feed-win">
        <p className="kicker">Opt-in · signature-verified</p>
        <h1 className="sec-title">The public ledger.</h1>
        <p className="lead">
          Every trade here was made through the agent and published by the wallet that made it. Nothing appears unless
          the trader signs to share it — and they can take it down at any time.
        </p>
        <FeedList />
      </Window>
      <p className="foot">
        Each entry is verified on-chain: the transaction succeeded, went through the agent&apos;s Uniswap, IntentRouter
        or LI.FI path, and the publishing signature matches the wallet that sent it. Amounts are the trader&apos;s quoted
        figures — open the transaction for exact settlement. Removing an entry hides it here only: every blockchain
        transaction stays public on-chain. <Link href="/agent">Make a trade →</Link>
      </p>
    </main>
  );
}
