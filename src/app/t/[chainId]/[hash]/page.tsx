import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Window } from "@/components/Window";
import { explorerAddress, explorerTx } from "@/lib/chains";
import { SITE_NAME } from "@/lib/site";
import { getTradeSummary, tradeHeadline } from "@/lib/trade-summary";

type Params = Promise<{ chainId: string; hash: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { chainId, hash } = await params;
  const s = await getTradeSummary(Number(chainId), hash).catch(() => null);
  const title = s ? tradeHeadline(s) : `A trade made with ${SITE_NAME}`;
  const description = "Swap and bridge across 20+ chains by typing one sentence.";
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

async function Receipt({ chainId, hash }: { chainId: number; hash: string }) {
  const s = await getTradeSummary(chainId, hash).catch(() => null);
  if (!s) {
    return (
      <>
        <h1 className="sec-title">Trade not found.</h1>
        <p className="lead">
          This transaction isn&apos;t a confirmed {SITE_NAME} trade — it may still be pending, or it was made elsewhere.
        </p>
      </>
    );
  }
  return (
    <>
      <p className="kicker">
        {s.kind === "bridge" ? "Bridged" : "Swapped"} with {SITE_NAME} · {s.chain}
      </p>
      <h1 className="big-title trade-headline">
        {s.out ? `${s.out.amount} ${s.out.symbol}` : "Tokens"}
        {s.in && (
          <>
            <br />→ <mark>{`${s.in.amount} ${s.in.symbol}`}</mark>
          </>
        )}
      </h1>
      <p className="lead">
        By{" "}
        <a href={explorerAddress(s.chainId, s.wallet)} target="_blank" rel="noreferrer" className="mono">
          {short(s.wallet)}
        </a>{" "}
        · read straight from the chain ·{" "}
        <a href={explorerTx(s.chainId, s.hash)} target="_blank" rel="noreferrer">
          view transaction ↗
        </a>
      </p>
    </>
  );
}

export default function TradePage({ params }: { params: Params }) {
  return (
    <main className="app-page">
      <Window title="Trade receipt" className="panel-win">
        <Suspense fallback={<p className="tool-pending"><span className="spinner" /> Reading the chain…</p>}>
          {params.then(({ chainId, hash }) => (
            <Receipt chainId={Number(chainId)} hash={hash} />
          ))}
        </Suspense>
        <div className="btn-row trade-cta">
          <Link href="/agent" className="btn btn-default">
            Make your own trade
          </Link>
          <Link href="/feed" className="btn">
            See the public feed
          </Link>
        </div>
      </Window>
    </main>
  );
}
