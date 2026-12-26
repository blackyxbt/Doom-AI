import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { markSvgDataUri } from "@/components/Logo";
import { SITE_HOST, SITE_NAME } from "@/lib/site";
import { getTradeSummary } from "@/lib/trade-summary";

export const alt = `A trade made with ${SITE_NAME}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The font doesn't depend on the request: load it once.
const pixel = readFile(join(process.cwd(), "assets/fonts/PixelifySans-Bold.ttf"));
const MARK = markSvgDataUri();
const DOTS = "radial-gradient(circle at 2px 2px, #000 1.6px, #fff 2px)";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export default async function Image({ params }: { params: Promise<{ chainId: string; hash: string }> }) {
  const { chainId, hash } = await params;
  const s = await getTradeSummary(Number(chainId), hash).catch(() => null);

  // ASCII only below: the pixel font has no glyphs for ◆ or →.
  const name = SITE_NAME.toUpperCase();
  const kicker = !s ? name : s.kind === "bridge" ? `BRIDGED WITH ${name}` : `SWAPPED WITH ${name}`;
  const from = s?.out ? `${s.out.amount} ${s.out.symbol}` : null;
  const to = s?.in ? `${s.in.amount} ${s.in.symbol}` : s?.kind === "bridge" ? "another chain" : null;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", padding: 36, backgroundImage: DOTS, backgroundSize: "9px 9px", fontFamily: "Pixelify" }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", background: "#fff", border: "7px solid #000", borderRadius: 26, boxShadow: "14px 14px 0 #000" }}>
          {/* status bar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 74, padding: "0 30px", borderBottom: "7px solid #000", fontSize: 30 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- rendered by ImageResponse, not the browser */}
              <img src={MARK} width={44} height={44} alt="" />
              <span>{name}</span>
            </div>
            <span>{s ? s.chain : "Multi-chain"}</span>
          </div>

          {/* body */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 56px", gap: 18 }}>
            <div style={{ display: "flex", fontSize: 30, letterSpacing: 4 }}>&gt; {kicker}</div>
            {from || to ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {from && <div style={{ display: "flex", fontSize: 84, lineHeight: 1 }}>{from}</div>}
                {to && (
                  <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 84, lineHeight: 1 }}>
                    {from && <span>-&gt;</span>}
                    <span style={{ background: "#000", color: "#fff", padding: "0 18px" }}>{to}</span>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", fontSize: 84, lineHeight: 1 }}>Trade by typing.</div>
            )}
            {s && <div style={{ display: "flex", fontSize: 26, color: "#333" }}>by {short(s.wallet)} - verified on-chain</div>}
          </div>

          {/* footer */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 78, padding: "0 30px", borderTop: "7px solid #000", fontSize: 30 }}>
            <span>&gt; one sentence in, one trade out</span>
            <span style={{ background: "#000", color: "#fff", padding: "6px 18px", borderRadius: 10 }}>{SITE_HOST}</span>
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Pixelify", data: await pixel, weight: 700, style: "normal" }] },
  );
}
