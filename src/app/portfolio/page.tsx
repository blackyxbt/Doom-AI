import type { Metadata } from "next";
import { PortfolioView } from "@/components/PortfolioView";
import { SolanaPortfolio } from "@/components/solana/SolanaPortfolio";
import { Window } from "@/components/Window";

export const metadata: Metadata = {
  title: "Portfolio",
  description: "What your wallet holds on each chain, valued at live prices.",
};

export default function PortfolioPage() {
  return (
    <main className="app-page">
      <Window title="Portfolio — holdings.dat" className="panel-win">
        <p className="kicker">Multi-chain</p>
        <h1 className="sec-title">Everything you hold.</h1>
        <PortfolioView />
        <SolanaPortfolio />
      </Window>
    </main>
  );
}
