import type { Metadata } from "next";
import { Chat } from "@/components/Chat";
import { WalletButton } from "@/components/WalletButton";
import { SolanaWalletButton } from "@/components/solana/SolanaWalletButton";
import { Window } from "@/components/Window";

export const metadata: Metadata = {
  title: "Agent",
  description: "Swap and bridge across chains by typing what you want.",
};

export default function AgentPage() {
  return (
    <main className="app-page">
      <Window title="Agent" right={
          <span className="wallet-connected">
            <SolanaWalletButton />
            <WalletButton />
          </span>
        } className="app-win">
        <Chat />
      </Window>
      <p className="foot">
        Non-custodial: the agent only prepares transactions, and you sign them. Leveraged positions can be liquidated.
        Not investment advice.
      </p>
    </main>
  );
}
