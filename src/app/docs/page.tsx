import type { Metadata } from "next";
import Link from "next/link";
import { Window } from "@/components/Window";
import { CopyAddress } from "@/components/CopyAddress";
import { chainName, SUPPORTED_CHAINS } from "@/lib/chains";
import { INTENT_ROUTER, INTENT_ROUTER_CHAIN } from "@/lib/intent-router";
import { LIGHTER } from "@/lib/perps";
import { SITE_NAME } from "@/lib/site";
import { SOLANA_ENABLED } from "@/lib/solana";
import { UNIVERSAL_ROUTER } from "@/lib/uniswap";

export const metadata: Metadata = {
  title: "Docs",
  description: `What ${SITE_NAME} is and how it works: swaps, bridges, futures, Solana, fees and smart contracts.`,
};

const SECTIONS = [
  { id: "about", label: "About" },
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How it works" },
  { id: "chains", label: "Chains" },
  { id: "futures", label: "Futures" },
  ...(SOLANA_ENABLED ? [{ id: "solana", label: "Solana" }] : []),
  { id: "fees", label: "Fees" },
  { id: "smart-contracts", label: "Smart contracts" },
  { id: "public-feed", label: "Public feed" },
  { id: "agent", label: "Agent" },
];

const PINNED = Object.entries(UNIVERSAL_ROUTER).map(([id, address]) => ({ chain: chainName(Number(id)), address }));

export default function DocsPage() {
  return (
    <main className="docs">
        <nav className="docs-tabs" aria-label="Sections">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.label}
            </a>
          ))}
        </nav>

        <div className="docs-body">
          <Window title="Docs — card file" className="doc">
            <p className="kicker">Documentation</p>
            <h1 className="big-title">How it works.</h1>
            <p className="lead">Everything you need to know before your first prompt.</p>
          </Window>

          <Window id="about" title="About" className="doc index-card">
            <p>
              {SITE_NAME} is an AI trading agent for <b>{SUPPORTED_CHAINS.length} EVM chains</b>
              {SOLANA_ENABLED ? <> and <b>Solana</b></> : null}. It turns a sentence into a ready-to-sign swap, bridge
              or futures order, so you don&apos;t have to hunt for pools, routes or contract addresses.
            </p>
            <p>
              It is non-custodial. It never holds funds, never sees your private keys and never sends a transaction on
              its own. You sign every action in your own wallet.
            </p>
          </Window>

          <Window id="features" title="Features" className="doc index-card">
            <p>The agent is a conversational layer over the best on-chain liquidity it can find:</p>
            <ul>
              <li>
                <b>Swaps.</b> Any token for any token on one chain. Routed through Uniswap v2/v3/v4 where its Universal
                Router is pinned, and through LI.FI&apos;s DEX aggregation everywhere else.
              </li>
              <li>
                <b>Bridges and cross-chain swaps.</b> Between any two supported chains via LI.FI (Across, Relay, Stargate
                and more), including bridge-and-swap in one step. <a href="#chains">Chains →</a>
              </li>
              <li>
                <b>Futures.</b> Long or short crypto and stock perpetuals on Lighter, e.g. “open BTC 5x $20 margin”.{" "}
                <a href="#futures">More →</a>
              </li>
              {SOLANA_ENABLED && (
                <li>
                  <b>Solana.</b> Swaps between SOL and any Solana token, routed through Jupiter. <a href="#solana">More →</a>
                </li>
              )}
              <li>
                <b>Portfolio.</b> What a wallet holds on each chain, valued in USD, with one-tap Buy / Sell.{" "}
                <Link href="/portfolio">Open →</Link>
              </li>
              <li>
                <b>Public feed.</b> Opt-in, signature-verified list of trades people chose to share.{" "}
                <a href="#public-feed">More →</a>
              </li>
              <li>
                <b>Safe defaults.</b> Ambiguous tickers are never guessed, decimals are read on-chain, and approvals are
                for the exact amount only.
              </li>
            </ul>
          </Window>

          <Window id="how-it-works" title="How it works" className="doc index-card">
            <ol className="flow">
              <li>
                <b>You type a request.</b> “Swap 0.05 ETH for USDC on Base” or “Bridge 50 USDC from Arbitrum and swap it
                into AVAX on Avalanche”. With no chain named, the agent uses the one your wallet is on.
              </li>
              <li>
                <b>The agent resolves tokens.</b> It searches LI.FI&apos;s token lists (and the chain&apos;s explorer
                for anything unlisted), shows you candidates if a ticker is ambiguous, and reads decimals from the contract.
              </li>
              <li>
                <b>It checks balances and quotes.</b> Uniswap&apos;s Trading API on chains with a pinned router, LI.FI
                for every other same-chain swap and for every cross-chain route.
              </li>
              <li>
                <b>You review a plan card.</b> Amount in, expected and minimum out, price impact, fees, gas, ETA and any
                warnings (balance shortfall, impact &gt; 3%, third-party recipient).
              </li>
              <li>
                <b>You sign.</b> Approve (exact amount), sign the Permit2 message if needed, then send the swap or
                bridge. For bridges, the card tracks the transfer until it lands.
              </li>
            </ol>
          </Window>

          <Window id="chains" title="Chains" className="doc index-card">
            <p>
              Same-chain swaps work on every chain below, and funds can move between any two of them. There is no hub
              chain: Base to Arbitrum works as well as Ethereum to Polygon.
            </p>
            <div className="examples">
              {SUPPORTED_CHAINS.map((c) => (
                <span key={c.id} className="chip">
                  {c.name}
                </span>
              ))}
              {SOLANA_ENABLED && <span className="chip">Solana (swaps)</span>}
            </div>
            <p className="muted small">
              Adding a chain is one line in <code>src/lib/chains.ts</code>, as long as LI.FI supports it. Public RPCs
              are used by default; set <code>NEXT_PUBLIC_RPC_URLS</code> to use your own.
            </p>
          </Window>

          <Window id="futures" title="Futures" className="doc index-card">
            <p>
              Type “open BTC 5x $20 margin”, “short ETH 3x with $15” or “close BTC” and the agent prepares a perpetual
              futures order on <b>Lighter</b>: crypto and stock markets, BTC up to 50x and stocks such as NVDA and TSLA
              up to 20x. The minimum position is $10 (margin × leverage).
            </p>
            <ol className="flow">
              <li>
                <b>Margin.</b> Your first order deposits USDG from your wallet on {chainName(LIGHTER.depositChainId)}{" "}
                into your own Lighter account (a small buffer above the margin covers fees). The agent never holds it.
                Ask the agent to bridge into USDG there if you hold funds elsewhere.
              </li>
              <li>
                <b>Trading key.</b> One wallet signature creates a Lighter trading key. That signature moves no funds;
                the key stays in your browser tab and the server never sees it. A second signature authorises it on
                Lighter the first time.
              </li>
              <li>
                <b>Order.</b> A market order that fills immediately or is cancelled, at no worse than 1% from the market
                price, in cross margin. The card then shows your entry and liquidation price.
              </li>
              <li>
                <b>Close.</b> Say “close BTC” and the agent closes the whole position with a reduce-only order.
              </li>
            </ol>
            <p className="muted small">
              Leveraged positions can be liquidated: you can lose your whole margin. Lighter&apos;s own trading fees
              apply. Not investment advice.
            </p>
          </Window>

          {SOLANA_ENABLED && (
            <Window id="solana" title="Solana" className="doc index-card">
              <p>
                Press <b>◎ Solana</b> on the agent page to connect Phantom, Solflare or Backpack. Your EVM wallet stays
                connected alongside it. Then ask: “swap 0.5 SOL for USDC”, “buy $10 of JUP with SOL”, “sell all my BONK
                for SOL”.
              </p>
              <ul>
                <li>
                  <b>Routing.</b> Every Solana swap is quoted and built by Jupiter, which searches every Solana exchange
                  for the best route. Your wallet signs and sends it.
                </li>
                <li>
                  <b>Look-alike checks.</b> When several tokens share a ticker, the agent shows them all (marking the
                  verified one) and asks. Unverified tokens are flagged with their mint, along with low liquidity, a
                  creator who can still mint or freeze tokens, and heavy holder concentration.
                </li>
                <li>
                  <b>Portfolio.</b> Your SOL and SPL tokens appear on the <Link href="/portfolio">portfolio</Link> page.
                </li>
              </ul>
              <p className="muted small">Not yet available: bridging between Solana and EVM chains, and Solana futures.</p>
            </Window>
          )}

          <Window id="fees" title="Fees" className="doc index-card">
            <div className="fee-grid">
              <div className="fee">
                <span className="fee-big">0%</span>
                <span>Platform fee</span>
              </div>
              <div className="fee">
                <span className="fee-big">Gas</span>
                <span>Network fee, paid in the chain&apos;s native coin{SOLANA_ENABLED ? " (SOL on Solana)" : ""}</span>
              </div>
              <div className="fee">
                <span className="fee-big">Route</span>
                <span>Pool, bridge or exchange fees set by Uniswap, the bridge{SOLANA_ENABLED ? ", Jupiter's route" : ""} or Lighter</span>
              </div>
            </div>
            <p className="muted">
              Nothing is added on top of the route. Every cost is shown on the plan card before you sign, so the number
              you see is the number you pay.
            </p>
          </Window>

          <Window id="smart-contracts" title="Smart contracts" className="doc index-card">
            <h3>Pinned Uniswap Universal Routers</h3>
            <dl className="contracts">
              {PINNED.map((p) => (
                <div key={p.chain}>
                  <dt>Universal Router 2.1.2 · {p.chain}</dt>
                  <dd className="mono">{p.address}</dd>
                </div>
              ))}
            </dl>
            <p className="muted small">
              Uniswap is only used on chains listed here, and any Uniswap swap transaction that doesn&apos;t target the
              pinned router is refused before it reaches your wallet. LI.FI transactions use the contract returned by
              the selected route, which your wallet shows before signing.
            </p>
            <h3>IntentRouter: optional on-path forwarder</h3>
            <p>
              A stateless contract that forwards each swap, unchanged, to the Universal Router, then enforces the
              outcome itself. Your balance of the token you bought must rise by at least the quoted minimum, any output
              sent back to the contract is passed on to you, and unspent input is refunded, all in the same transaction.
              No owner, no fees, no upgrades, no funds held. Source and tests are in <code>contracts/</code>.
            </p>
            <dl className="contracts">
              <dt>IntentRouter{INTENT_ROUTER_CHAIN ? ` · ${chainName(INTENT_ROUTER_CHAIN)}` : ""}</dt>
              {INTENT_ROUTER ? (
                <dd className="ca-dd">
                  <CopyAddress address={INTENT_ROUTER} />
                </dd>
              ) : (
                <dd>Not deployed in this environment. Swaps go straight to the Universal Router.</dd>
              )}
            </dl>
            <p className="muted small">
              Only native-coin Uniswap swaps route through IntentRouter. Token-input swaps go directly to the Universal
              Router, because Uniswap&apos;s Permit2 signature flow can&apos;t pass through a forwarder.
            </p>
          </Window>

          <Window id="public-feed" title="Public feed" className="doc index-card">
            <p>
              The <Link href="/feed">public feed</Link> lists trades made through the agent, but only the ones their
              traders chose to share. After a swap or bridge completes, the plan card offers <b>Share on public
              feed</b>. Nothing is published unless you press it.
            </p>
            <ul>
              <li>
                <b>Gasless opt-in.</b> Your wallet signs a short message naming the transaction and the trade. No
                transaction, no fee.
              </li>
              <li>
                <b>Verified.</b> The server checks on-chain that the transaction succeeded, went through the agent&apos;s
                Uniswap, IntentRouter or LI.FI path, and that the signature comes from the wallet that sent it. Nobody
                can publish your trade but you.
              </li>
              <li>
                <b>Reversible.</b> Connect the same wallet on the feed and press <b>Remove</b>. This hides it here only:
                like every blockchain transaction, the trade itself stays public on-chain.
              </li>
            </ul>
          </Window>

          <Window id="agent" title="Agent" className="doc index-card">
            <p>
              The agent page is where it all happens. Connect a browser wallet (MetaMask, Rabby and others) or a phone
              wallet through WalletConnect, pick a network, and say what you want.
              {SOLANA_ENABLED ? " For Solana, connect Phantom, Solflare or Backpack with the ◎ Solana button." : ""}
            </p>
            <div className="examples">
              {[
                "Swap 0.05 ETH for USDC on Base",
                "Bridge 0.1 ETH from Optimism to Arbitrum",
                "Buy $25 of ARB with USDC on Arbitrum",
                "Open BTC 5x $20 margin",
                ...(SOLANA_ENABLED ? ["Swap 0.5 SOL for USDC"] : []),
              ].map((e) => (
                <span key={e} className="chip">
                  {e}
                </span>
              ))}
            </div>
            <Link href="/agent" className="btn btn-default doc-cta">
              Open the agent →
            </Link>
            <p className="muted small">
              Leveraged positions can be liquidated. Tokenized stocks are not brokerage shares and may be unavailable in
              your jurisdiction. The agent does not give investment advice.
            </p>
          </Window>
        </div>
    </main>
  );
}
