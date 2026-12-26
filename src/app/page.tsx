import Link from "next/link";
import { DeskScene } from "@/components/desk/DeskScene";
import { Logo, Mark } from "@/components/Logo";
import { Window } from "@/components/Window";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import { REPO_URL, SITE_NAME } from "@/lib/site";

const TICKER = [
  "ETHEREUM", "ARBITRUM", "BASE", "OPTIMISM", "POLYGON", "BNB", "AVALANCHE", "LINEA", "SCROLL", "ZKSYNC",
  "SOLANA", "UNISWAP", "LI.FI", "JUPITER", "LIGHTER", "ACROSS", "RELAY", "STARGATE", "PERMIT2",
];

const SPECS = [
  { v: String(SUPPORTED_CHAINS.length), k: "EVM chains", d: "Swap on any of them, or between any two" },
  { v: "+1", k: "Solana", d: "SPL tokens through Jupiter, with a Solana wallet" },
  { v: "0%", k: "Platform fee", d: "You pay the route and gas, nothing else" },
  { v: "100%", k: "Self-custody", d: "Keys never leave your wallet" },
];

const ENGINE = [
  { n: "01", t: "Intent", b: "Type a request in plain language. The agent turns it into an exact spec: asset, amount, side, source chain and destination chain." },
  { n: "02", t: "Routing", b: "It resolves tokens against on-chain state, checks balances and compares routes from Uniswap, LI.FI's DEX and bridge aggregation, Jupiter on Solana and Lighter for futures." },
  { n: "03", t: "Signature", b: "You get a plan card with every cost and warning. Approve, sign and broadcast from your own wallet. The agent never holds funds." },
];

const GUARDRAILS = [
  { t: "Router allowlist", b: "Uniswap calldata aimed at anything but the chain's pinned Universal Router is rejected before it reaches your wallet." },
  { t: "On-chain precision", b: "Token decimals are read from the contract, never taken from a search index." },
  { t: "Look-alike protection", b: "Ambiguous tickers come back as a list of candidates, and unverified or thinly traded Solana tokens are flagged. The agent never guesses." },
  { t: "Exact-amount approvals", b: "Allowances match the trade size. No unlimited approvals." },
  { t: "Risk checks", b: "Price impact above 3%, balance shortfalls and third-party recipients are flagged before you sign. Futures fills are capped at 1% from market." },
  { t: "Non-custodial core", b: "The agent prepares, you authorize. Funds and keys stay with you." },
];

const SUITE = [
  { t: "Swap", b: "Any token for any token on one chain, routed through Uniswap or LI.FI's DEX aggregation.", cta: "Swap" },
  { t: "Bridge", b: "Move funds between any two supported chains, through Across, Relay, Stargate and more.", cta: "Bridge" },
  { t: "Cross-chain swap", b: "“Bridge 50 USDC from Arbitrum and swap it into AVAX.” One plan, one signature.", cta: "Try it" },
  { t: "Futures", b: "“Open BTC 5x $20 margin.” Long or short crypto and stock perpetuals on Lighter.", cta: "Trade futures" },
  { t: "Solana", b: "Swap SOL and SPL tokens through Jupiter with Phantom, Solflare or Backpack.", cta: "Trade Solana" },
  { t: "Portfolio", b: "Every token a wallet holds on a chain, valued at live prices, with one-click buy and sell prompts.", cta: "Open portfolio", href: "/portfolio" },
];

const NETWORKS = SUPPORTED_CHAINS.slice(1, 7).map((c) => c.name);

export default function Landing() {
  return (
    <main className="landing">
      <div className="desk-wrap">
        <DeskScene />
        <p className="desk-hint">
          <span className="blink-dot" /> Click anything on the desk, or scroll for the full tour.
        </p>
      </div>

      <Window title="Welcome.txt" className="welcome">
        <div className="welcome-row">
          <Mark size={112} className="welcome-mark" />
          <div>
            <p className="kicker">Intent-based execution · {SUPPORTED_CHAINS.length} EVM chains · Solana</p>
            <h1 className="big-title">
              Say it.
              <br />
              Sign it.
            </h1>
          </div>
        </div>
        <p className="lead">
          {SITE_NAME} is an AI agent for on-chain trading. Swap on one chain, move funds between chains or open a
          futures position. You type one sentence and get back a verified transaction, ready to sign.
        </p>
        <div className="btn-row">
          <Link href="/agent" className="btn btn-default">
            Open the agent
          </Link>
          <Link href="/docs" className="btn">
            Read the docs
          </Link>
        </div>
      </Window>

      <div className="ticker" aria-hidden="true">
        <div className="ticker-track">
          {[...TICKER, ...TICKER].map((t, i) => (
            <span key={i}>
              {t}
              <i>◆</i>
            </span>
          ))}
        </div>
      </div>

      <section className="spotlight">
        <div className="spot-copy">
          <p className="kicker">How it reads you</p>
          <h2 className="sec-title">
            Natural language in, <mark>calldata</mark> out
          </h2>
          <p className="lead">
            The agent compiles a request into transactions you can check before signing. It reads live liquidity,
            resolves tokens against the chain itself and composes cross-chain routes. The final signature is always
            yours.
          </p>
          <ul className="checks">
            <li>
              <b>Intent parser:</b> asset, amount, side and chains from a single sentence.
            </li>
            <li>
              <b>Live routing:</b> Uniswap pools and LI.FI&apos;s DEX and bridge network, queried in real time.
            </li>
            <li>
              <b>Checked output:</b> swap calldata is matched against allowlisted contracts before it reaches you.
            </li>
          </ul>
          <Link href="/agent" className="btn btn-default">
            Try a prompt →
          </Link>
        </div>

        <Window title="Agent — example session" className="term-win">
          <div className="term">
            <div className="term-user">Bridge 50 USDC from Arbitrum and swap it into ETH on Base</div>
            <ol className="term-trace">
              <li><code>find_token</code> USDC on Arbitrum · decimals read on-chain</li>
              <li><code>get_balances</code> 50.00 USDC available on Arbitrum</li>
              <li><code>quote_bridge</code> LI.FI best route · bridge + swap in one step</li>
            </ol>
            <div className="term-plan">
              <div><small>You pay · Arbitrum</small><strong>50 USDC</strong></div>
              <span>→</span>
              <div><small>You get · Base</small><strong>ETH</strong></div>
            </div>
            <div className="term-steps">
              <span>approve</span><span>bridge</span><span className="on">sign in wallet</span>
            </div>
          </div>
        </Window>
      </section>

      <section className="specs">
        {SPECS.map((s) => (
          <Window key={s.k} title={s.k} className="spec">
            <span className="spec-v">{s.v}</span>
            <span className="muted">{s.d}</span>
          </Window>
        ))}
      </section>

      <Window title="Features" className="guard suite">
        <h2 className="sec-title">One chat. Six ways to trade.</h2>
        <p className="lead">Every tool runs from the same conversation, and every transaction is signed in your own wallet.</p>
        <div className="guard-grid">
          {SUITE.map((s, i) => (
            <div key={s.t} className="guard-item">
              <span className="guard-i">{String(i + 1).padStart(2, "0")}</span>
              <h3>{s.t}</h3>
              <p>{s.b}</p>
              <Link href={s.href ?? "/agent"} className="suite-link">
                {s.cta} →
              </Link>
            </div>
          ))}
        </div>
      </Window>

      <section>
        <p className="kicker">The pipeline</p>
        <h2 className="sec-title">From request to settlement, in three steps.</h2>
        <div className="engine">
          {ENGINE.map((s) => (
            <Window key={s.n} title={`Step ${s.n}`} className="step">
              <h3>{s.t}</h3>
              <p>{s.b}</p>
            </Window>
          ))}
        </div>
      </section>

      <Window title="Security" className="guard">
        <h2 className="sec-title">Safety checks in the execution path.</h2>
        <p className="lead">Every check runs before anything is sent to your wallet.</p>
        <div className="guard-grid">
          {GUARDRAILS.map((g, i) => (
            <div key={g.t} className="guard-item">
              <span className="guard-i">{String(i + 1).padStart(2, "0")}</span>
              <h3>{g.t}</h3>
              <p>{g.b}</p>
            </div>
          ))}
        </div>
      </Window>

      <section className="coverage">
        <div>
          <p className="kicker">Coverage</p>
          <h2 className="sec-title">Any chain to any chain.</h2>
          <p className="lead">
            There is no home chain. Same-chain swaps work on every supported network, and value moves between any two
            of them through the best bridge route LI.FI can find.
          </p>
          <p className="muted">
            <b>Solana</b> works natively too: connect a Solana wallet next to your EVM one and trade through Jupiter.
          </p>
        </div>
        <div className="hub">
          <div className="hub-core">
            <Mark size={48} />
            <b>{SUPPORTED_CHAINS.length} chains</b>
            <span>+ Solana</span>
          </div>
          {NETWORKS.map((n, i) => (
            <span key={n} className="hub-node" style={{ ["--i" as string]: i }}>
              {n}
            </span>
          ))}
        </div>
      </section>

      <section className="finale">
        <h2 className="big-title">
          Stop clicking.
          <br />
          Start typing.
        </h2>
        <div className="btn-row">
          <Link href="/agent" className="btn btn-default">
            Launch the agent
          </Link>
          <Link href="/docs" className="btn">
            Explore the docs
          </Link>
          {REPO_URL && (
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="btn">
              View source ↗
            </a>
          )}
        </div>
      </section>

      <footer className="site-foot">
        <Logo size={26} />
        <p>
          © 2026 {SITE_NAME} · Non-custodial · Leveraged positions can be liquidated · Not investment advice
        </p>
      </footer>
    </main>
  );
}
