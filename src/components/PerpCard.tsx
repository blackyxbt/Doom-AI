"use client";

import { useState } from "react";
import { erc20Abi, parseAbi, parseUnits } from "viem";
import { useConfig } from "wagmi";
import { readContract, signMessage, switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { chainName } from "@/lib/chains";
import {
  ensureTradingKey,
  findAccount,
  nextNonce,
  position,
  sendTx,
  signMarketOrder,
  signUpdateLeverage,
  type LivePosition,
} from "@/lib/lighter-client";
import { LIGHTER, type PerpPlan } from "@/lib/perps";
import { walletError } from "@/lib/wallet-errors";
import { useWallet } from "./useWallet";

const DEPOSIT_ABI = parseAbi(["function deposit(address _to, uint16 _assetIndex, uint8 _routeType, uint256 _amount) payable"]);
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 4 : 2 });

type Step = "idle" | "working" | "done" | "error";

export function PerpCard({ plan }: { plan: PerpPlan }) {
  const config = useConfig();
  const { address, chainId } = useWallet();
  const [step, setStep] = useState<Step>("idle");
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<LivePosition | null | undefined>(undefined);

  const opening = plan.action === "open";
  const m = plan.market;

  async function depositMargin(owner: `0x${string}`) {
    const amount = parseUnits(plan.depositUsdg.toFixed(6), 6);
    const bal = await readContract(config, { chainId: LIGHTER.depositChainId as never, address: LIGHTER.usdg, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
    if (bal < amount) throw new Error(`You need ${plan.depositUsdg} USDG on ${chainName(LIGHTER.depositChainId)} for margin. Ask the agent to swap or bridge some into USDG there first.`);
    const allowance = await readContract(config, { chainId: LIGHTER.depositChainId as never, address: LIGHTER.usdg, abi: erc20Abi, functionName: "allowance", args: [owner, LIGHTER.contract] });
    if (allowance < amount) {
      setStatus("Approve USDG in your wallet…");
      const h = await writeContract(config, { chainId: LIGHTER.depositChainId as never, address: LIGHTER.usdg, abi: erc20Abi, functionName: "approve", args: [LIGHTER.contract, amount] });
      await waitForTransactionReceipt(config, { chainId: LIGHTER.depositChainId as never, hash: h });
    }
    const before = (await findAccount(owner))?.collateral ?? 0;
    setStatus("Confirm the margin deposit in your wallet…");
    const h = await writeContract(config, {
      chainId: LIGHTER.depositChainId as never,
      address: LIGHTER.contract,
      abi: DEPOSIT_ABI,
      functionName: "deposit",
      args: [owner, LIGHTER.usdgAssetIndex, LIGHTER.perpsRoute, amount],
    });
    const r = await waitForTransactionReceipt(config, { chainId: LIGHTER.depositChainId as never, hash: h });
    if (r.status !== "success") throw new Error("The deposit transaction reverted");

    setStatus("Waiting for Lighter to credit your margin (usually under a few minutes)…");
    for (let i = 0; i < 90; i++) {
      const a = await findAccount(owner);
      if (a && a.collateral >= before + plan.depositUsdg * 0.99) return a.index;
      await new Promise((res) => setTimeout(res, 4000));
    }
    throw new Error("Lighter hasn't credited the deposit yet. Your USDG is safe — try the order again in a few minutes.");
  }

  async function execute() {
    if (!address) return setError("Connect your wallet first");
    setError(undefined);
    setStep("working");
    try {
      if (chainId !== LIGHTER.depositChainId) await switchChain(config, { chainId: LIGHTER.depositChainId as never });

      let account = plan.account.index ?? (await findAccount(address))?.index ?? null;
      if (opening && plan.depositUsdg > 0) account = await depositMargin(address);
      if (account === null) throw new Error("No Lighter account for this wallet yet");

      await ensureTradingKey(account, (message) => signMessage(config, { message }), setStatus);

      setStatus("Placing the order on Lighter…");
      let nonce = await nextNonce(account);
      if (opening) {
        await sendTx(LIGHTER.tx.updateLeverage, await signUpdateLeverage(account, m.marketId, plan.leverage, nonce));
        nonce += 1;
      }
      const isAsk = opening ? plan.side === "short" : plan.side === "long"; // closing a long sells
      await sendTx(
        LIGHTER.tx.createOrder,
        await signMarketOrder({ account, marketId: m.marketId, sizeInt: plan.sizeInt, worstPriceInt: plan.worstPriceInt, isAsk, reduceOnly: !opening, nonce }),
      );

      setStatus("Confirming fill…");
      let pos: LivePosition | null = null;
      for (let i = 0; i < 8; i++) {
        await new Promise((res) => setTimeout(res, 1500));
        pos = await position(account, m.marketId);
        if (opening ? pos : !pos) break;
      }
      setResult(pos);
      setStep("done");
    } catch (e) {
      setError(walletError(e));
      setStep("error");
    } finally {
      setStatus("");
    }
  }

  const sideTag = opening ? (plan.side === "long" ? "LONG" : "SHORT") : "CLOSE";
  return (
    <div className="card perp-card">
      <div className="card-head">
        <span className="tag">{`PERP · ${sideTag}`}</span>
        <span className="muted">Lighter · margin on {chainName(LIGHTER.depositChainId)}</span>
      </div>

      <div className="perp-main">
        <b className="amount">
          {opening ? `${plan.side === "long" ? "Long" : "Short"} ${m.symbol} ${plan.leverage}x` : `Close ${m.symbol} ${plan.side}`}
        </b>
        <span className="muted small">
          {plan.size} {m.symbol} ≈ {usd(plan.notionalUsd)} position
          {opening ? ` · ${usd(plan.marginUsd)} margin` : ""}
        </span>
      </div>

      <dl className="facts">
        <dt>Market price</dt>
        <dd>{usd(m.lastPrice)}</dd>
        <dt>Worst fill price</dt>
        <dd>{usd(plan.worstPrice)} (1%)</dd>
        {opening && plan.depositUsdg > 0 && (
          <>
            <dt>Margin deposit</dt>
            <dd>{plan.depositUsdg} USDG</dd>
          </>
        )}
      </dl>
      {plan.warnings.map((w) => (
        <div key={w} className="warn">{w}</div>
      ))}

      {step !== "done" && (
        <div className="actions">
          <button className="btn-primary" disabled={step === "working"} onClick={execute}>
            {step === "working" ? "Working…" : step === "error" ? "Try again" : opening ? `Open ${plan.side}` : "Close position"}
          </button>
        </div>
      )}
      {status && <div className="tool-pending"><span className="spinner" /> {status}</div>}
      {error && <div className="err">{error}</div>}

      {step === "done" && (
        <div className="share">
          {opening && result ? (
            <p>
              ✓ {result.sign > 0 ? "Long" : "Short"} {Math.abs(result.size)} {m.symbol} at {usd(result.entry)} ·{" "}
              <b>liquidation {usd(result.liquidation)}</b>
            </p>
          ) : opening ? (
            <p>Order sent, but no position showed up — the market may have moved past the 1% limit. Nothing was filled.</p>
          ) : result ? (
            <p>Close sent; part of the position may remain ({Math.abs(result.size)} {m.symbol}).</p>
          ) : (
            <p>✓ {m.symbol} position closed.</p>
          )}
          <p className="muted small">To close it later, just say “close {m.symbol}”.</p>
        </div>
      )}
    </div>
  );
}
