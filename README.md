# Doom AI

An AI agent that turns one sentence into a ready-to-sign on-chain transaction. It supports same-chain swaps on
20 EVM chains, bridges and cross-chain swaps between any two of them, perpetual futures on Lighter, and swaps
on Solana.

- **Swaps:** any token for any token on one chain. Routed through the Uniswap Trading API where a Universal
  Router is pinned, and LI.FI's DEX aggregation everywhere else.
- **Bridges and cross-chain swaps:** any supported chain to any other via LI.FI (Across, Relay, Stargate…),
  including bridge-and-swap in one step.
- **Futures:** long or short crypto and stock perpetuals on Lighter from a prompt ("open BTC 5x $20 margin").
- **Solana:** SPL swaps through Jupiter, with Phantom, Solflare or Backpack (`NEXT_PUBLIC_SOLANA=1`).
- **Non-custodial:** the agent only prepares transactions. Every approve, permit, swap and bridge is signed by
  the user in their own wallet.

Supported EVM chains: Ethereum, Arbitrum, Base, Optimism, Polygon, BNB Chain, Avalanche, Linea, Scroll, zkSync,
Blast, Mantle, Gnosis, Celo, Unichain, Sonic, Berachain, Mode, World Chain and Robinhood Chain. Adding one is a
single line in `src/lib/chains.ts`.

```
"Bridge 50 USDC from Arbitrum and swap it into ETH on Base"
        │
        ▼
 /api/chat  (Claude + tools, AI SDK streamText)
   find_token   LI.FI token list → Blockscout search fallback → on-chain decimals
   get_balances viem RPC reads
   quote_swap   Uniswap /check_approval + /quote on pinned chains, else LI.FI same-chain
   quote_bridge LI.FI /quote + allowance check, any chain pair
   perp_order   Lighter market data + account sizing
        │  returns an ExecutionPlan
        ▼
 <PlanCard>  approve → sign Permit2 → /api/swap builds tx → wallet sends → receipt
                                         (bridge: polls /api/bridge-status until DONE)
```

## Run it

```bash
cp .env.example .env.local   # add ANTHROPIC_API_KEY (UNISWAP_API_KEY and the rest are optional)
npm install
npm run dev                  # http://localhost:3000
```

Use any injected wallet (MetaMask, Rabby…), or set `NEXT_PUBLIC_WC_PROJECT_ID` for WalletConnect. The wallet chip
on the agent page switches networks.

## Layout

| Path | What it does |
| --- | --- |
| `src/lib/chains.ts` | Supported chains, aliases, RPC overrides, explorer links |
| `src/lib/tokens.ts` | Token resolution (symbols, names, addresses) and balances, on any chain |
| `src/lib/uniswap.ts` | Uniswap Trading API client; refuses any swap tx not sent to the chain's pinned Universal Router |
| `src/lib/lifi.ts` | LI.FI quote / status client; exact-amount approvals only |
| `src/lib/agent-tools.ts` | The agent's tools and the `ExecutionPlan` shape the UI renders |
| `src/lib/perps*.ts`, `lighter-client.ts` | Lighter futures: sizing on the server, order signing in the browser |
| `src/lib/solana*.ts` | Jupiter routing and Solana wallet support |
| `src/app/api/chat/route.ts` | Agent loop (AI SDK, `streamText`, up to 6 steps, prompt caching, rate limits) |
| `src/app/api/swap/route.ts` | Builds the final Uniswap swap tx after the Permit2 signature |
| `src/components/PlanCard.tsx` | The approve → sign → execute flow |
| `src/app/portfolio`, `src/app/feed` | Per-chain portfolio and the opt-in, signature-verified public trade feed |
| `contracts/` | `IntentRouter`, an optional on-path forwarder with Foundry unit and fork tests |

## Safety rails

- Ambiguous tickers are never guessed: the agent shows candidates, because look-alike tokens exist on every chain.
- Token decimals are always read on-chain, never taken from a search index.
- Approvals are for the exact amount, never unlimited.
- Uniswap is only used where its Universal Router is pinned (`src/lib/uniswap.ts`, or `UNIVERSAL_ROUTERS`), and
  swap calldata aimed at any other address is refused.
- Balance shortfalls, price impact above 3% and third-party recipients show as warnings on the card.
- Chat is rate-limited per IP, per wallet and site-wide, because every message spends LLM credit.

## Before mainnet

- **Verify addresses yourself.** Check every pinned Universal Router on Uniswap's deployment page and the chain's
  explorer before adding it.
- **Use your own RPCs.** Public endpoints are rate-limited; set `NEXT_PUBLIC_RPC_URLS`.
- **Compliance.** Tokenized stocks and leveraged products aren't available everywhere. Add geo-gating and terms
  as your counsel advises.
- **Ideas for next steps:** UniswapX routing (gasless, MEV-protected), Solana ⇄ EVM bridging, and cost-basis P&L
  in the portfolio.
