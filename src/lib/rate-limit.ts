import { getKV } from "./kv";

/**
 * Fixed-window limits for /api/chat, which spends the project's Anthropic credit on every message.
 * Tune with env vars; the defaults keep a small credit balance alive.
 */
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
export const CHAT_LIMITS = {
  perIpBurst: num(process.env.CHAT_LIMIT_PER_IP_10MIN, 15), // messages per IP per 10 minutes
  perIpDay: num(process.env.CHAT_LIMIT_PER_IP_DAY, 60),
  perWalletDay: num(process.env.CHAT_LIMIT_PER_WALLET_DAY, 60),
  siteDay: num(process.env.CHAT_LIMIT_SITE_DAY, 300), // hard daily ceiling for the whole site
};

export function clientIp(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

export type LimitResult = { ok: true } | { ok: false; message: string; retryAfterSec: number };

/** Counts one chat message against every window; the first window exceeded wins. Fails open if storage is down. */
export async function checkChatLimit(ip: string, wallet?: string): Promise<LimitResult> {
  const now = Math.floor(Date.now() / 1000);
  const tenMin = Math.floor(now / 600);
  const day = Math.floor(now / 86400);
  const untilNextDay = (day + 1) * 86400 - now;

  const windows: { key: string; limit: number; ttl: number; message: string; retry: number }[] = [
    { key: `rl:chat:ip10:${ip}:${tenMin}`, limit: CHAT_LIMITS.perIpBurst, ttl: 660, message: "You're sending messages quickly — take a short break and try again in a few minutes.", retry: (tenMin + 1) * 600 - now },
    { key: `rl:chat:ipday:${ip}:${day}`, limit: CHAT_LIMITS.perIpDay, ttl: 90000, message: "You've reached today's message limit. It resets at midnight UTC.", retry: untilNextDay },
    ...(wallet
      ? [{ key: `rl:chat:wal:${wallet.toLowerCase()}:${day}`, limit: CHAT_LIMITS.perWalletDay, ttl: 90000, message: "This wallet has reached today's message limit. It resets at midnight UTC.", retry: untilNextDay }]
      : []),
    { key: `rl:chat:site:${day}`, limit: CHAT_LIMITS.siteDay, ttl: 90000, message: "The agent is at capacity for today. Please come back tomorrow.", retry: untilNextDay },
  ];

  try {
    const kv = getKV();
    for (const w of windows) {
      const n = await kv.incrBy(w.key, 1, w.ttl);
      if (n > w.limit) return { ok: false, message: w.message, retryAfterSec: Math.max(1, w.retry) };
    }
  } catch (e) {
    console.error("chat rate limit unavailable:", (e as Error).message);
  }
  return { ok: true };
}
