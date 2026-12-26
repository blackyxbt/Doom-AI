# IntentRouter

An optional on-path forwarder for the agent's Uniswap swaps. Every call goes, unchanged, to one immutable
Uniswap Universal Router 2.1.2, set at deployment. On top of the router's own checks, IntentRouter
enforces in the same transaction:

1. **Minimum output.** The recipient's balance of `tokenOut` must grow by at least `minAmountOut`,
   measured independently of whatever the calldata says. Calldata that pays someone else reverts.
2. **Output forwarding.** Anything the router sends back to IntentRouter (`MSG_SENDER` recipients,
   unwrapped ETH) is passed on to the recipient.
3. **Refunds.** Unspent input goes back to the caller.

It has no owner, no fees and no upgrade path. It holds no funds between transactions, is reentrancy-locked
and rejects stray ETH. It emits `RoutedSwap` for every trade.

## What can go through it

| Input | Works with Uniswap Trading API calldata? |
| --- | --- |
| Native ETH | **Yes.** WRAP_ETH spends the router's own balance, so standard calldata forwards as-is. |
| ERC20 | Only with calldata built for `payerIsUser = false` (IntentRouter pays the router up front). The API's Permit2 flow signs for the user as payer and **cannot** pass through any forwarder. |

The web app routes a swap through IntentRouter only when all of these hold: `NEXT_PUBLIC_INTENT_ROUTER`
is set, the swap is on `NEXT_PUBLIC_INTENT_ROUTER_CHAIN`, the input is native ETH, and the route goes
through Uniswap. Everything else goes straight to the Universal Router or LI.FI.

## Build and test

```bash
forge install foundry-rs/forge-std          # lib/ is gitignored
forge test                                  # unit tests, including fuzzing
FORK_RPC_URL=<rpc> FORK_UNIVERSAL_ROUTER=0x... FORK_WETH=0x... forge test --match-contract Fork
```

The fork suite runs IntentRouter against the **real** Universal Router (ETH → WETH via `MSG_SENDER`).
`script/fetch-uniswap-calldata.mjs` pulls a live Trading API route for `test_fork_realUniswapApiCalldata`.
Some Uniswap v4 pools use hooks that reject swaps on a local fork even when called directly, so that test
can fail for reasons unrelated to IntentRouter. If it does, try the same call directly first.

## Deploy

```bash
cast wallet import deployer --interactive
UNIVERSAL_ROUTER=0x... forge script script/Deploy.s.sol --rpc-url <rpc> --account deployer --broadcast
```

**Not audited.** Get an independent review before routing real user funds through it.
