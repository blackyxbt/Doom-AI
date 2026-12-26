import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { redisRestCredentials } from "./feed-store";

/**
 * Tiny key-value layer for rate limits and cached trade receipts. Upstash Redis (REST) in production — same credentials as the
 * public feed — and a JSON file for local development. On Vercel without Redis it refuses to run:
 * rate limits must never silently reset.
 */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  /** Set only if absent. Returns true when this call created the key. */
  setNX(key: string, value: string, ttlSec?: number): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Atomic add; returns the new value. `ttlSec` sets an expiry when the key is first created. */
  incrBy(key: string, by: number, ttlSec?: number): Promise<number>;
  /** Sorted sets, for leaderboards. */
  zIncrBy(key: string, member: string, by: number): Promise<number>;
  /** Highest scores first, as [member, score] pairs. */
  zTop(key: string, count: number): Promise<[string, number][]>;
  zScore(key: string, member: string): Promise<number | null>;
  /** 0-based position from the top, or null if absent. */
  zRank(key: string, member: string): Promise<number | null>;
  zCard(key: string): Promise<number>;
}

class RedisKV implements KV {
  constructor(private url: string, private token: string) {}

  private async cmd<T>(...args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const json = (await res.json()) as { result?: T; error?: string };
    if (!res.ok || json.error) throw new Error(`kv: ${json.error ?? res.status}`);
    return json.result as T;
  }

  get(key: string) {
    return this.cmd<string | null>("GET", key);
  }
  async set(key: string, value: string, ttlSec?: number) {
    await (ttlSec ? this.cmd("SET", key, value, "EX", ttlSec) : this.cmd("SET", key, value));
  }
  async setNX(key: string, value: string, ttlSec?: number) {
    const r = await (ttlSec ? this.cmd("SET", key, value, "NX", "EX", ttlSec) : this.cmd("SET", key, value, "NX"));
    return r === "OK";
  }
  async del(key: string) {
    await this.cmd("DEL", key);
  }
  async incrBy(key: string, by: number, ttlSec?: number) {
    const n = await this.cmd<number>("INCRBY", key, by);
    if (ttlSec && n === by) await this.cmd("EXPIRE", key, ttlSec);
    return n;
  }
  async zIncrBy(key: string, member: string, by: number) {
    return Number(await this.cmd<string>("ZINCRBY", key, by, member));
  }
  async zTop(key: string, count: number) {
    const flat = await this.cmd<string[]>("ZREVRANGE", key, 0, count - 1, "WITHSCORES");
    const out: [string, number][] = [];
    for (let i = 0; i < flat.length; i += 2) out.push([flat[i], Number(flat[i + 1])]);
    return out;
  }
  async zScore(key: string, member: string) {
    const r = await this.cmd<string | null>("ZSCORE", key, member);
    return r === null ? null : Number(r);
  }
  zRank(key: string, member: string) {
    return this.cmd<number | null>("ZREVRANK", key, member);
  }
  zCard(key: string) {
    return this.cmd<number>("ZCARD", key);
  }
}

type Row = { v: string; exp?: number };

class FileKV implements KV {
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private path: string) {}

  private async load(): Promise<Record<string, Row>> {
    try {
      const all = JSON.parse(await readFile(this.path, "utf8")) as Record<string, Row>;
      const now = Date.now();
      for (const k of Object.keys(all)) if (all[k].exp && all[k].exp! < now) delete all[k];
      return all;
    } catch {
      return {};
    }
  }

  private mutate<T>(fn: (all: Record<string, Row>) => T): Promise<T> {
    const next = this.chain.then(async () => {
      const all = await this.load();
      const out = fn(all);
      await mkdir(dirname(this.path), { recursive: true });
      await writeFile(`${this.path}.tmp`, JSON.stringify(all));
      await rename(`${this.path}.tmp`, this.path);
      return out;
    });
    this.chain = next.catch(() => {});
    return next;
  }

  async get(key: string) {
    return (await this.load())[key]?.v ?? null;
  }
  set(key: string, value: string, ttlSec?: number) {
    return this.mutate((all) => {
      all[key] = { v: value, exp: ttlSec ? Date.now() + ttlSec * 1000 : undefined };
    });
  }
  setNX(key: string, value: string, ttlSec?: number) {
    return this.mutate((all) => {
      if (all[key]) return false;
      all[key] = { v: value, exp: ttlSec ? Date.now() + ttlSec * 1000 : undefined };
      return true;
    });
  }
  del(key: string) {
    return this.mutate((all) => {
      delete all[key];
    });
  }
  incrBy(key: string, by: number, ttlSec?: number) {
    return this.mutate((all) => {
      const n = Number(all[key]?.v ?? 0) + by;
      all[key] = { v: String(n), exp: all[key]?.exp ?? (ttlSec ? Date.now() + ttlSec * 1000 : undefined) };
      return n;
    });
  }
  private async zset(key: string): Promise<Record<string, number>> {
    const raw = (await this.load())[key]?.v;
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  }
  private async sorted(key: string) {
    return Object.entries(await this.zset(key)).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]));
  }
  zIncrBy(key: string, member: string, by: number) {
    return this.mutate((all) => {
      const z = all[key] ? (JSON.parse(all[key].v) as Record<string, number>) : {};
      z[member] = (z[member] ?? 0) + by;
      all[key] = { v: JSON.stringify(z) };
      return z[member];
    });
  }
  async zTop(key: string, count: number) {
    return (await this.sorted(key)).slice(0, count);
  }
  async zScore(key: string, member: string) {
    return (await this.zset(key))[member] ?? null;
  }
  async zRank(key: string, member: string) {
    const i = (await this.sorted(key)).findIndex(([m]) => m === member);
    return i < 0 ? null : i;
  }
  async zCard(key: string) {
    return Object.keys(await this.zset(key)).length;
  }
}

let kv: KV | undefined;
export function getKV(): KV {
  if (kv) return kv;
  const creds = redisRestCredentials();
  if (creds) kv = new RedisKV(creds.url, creds.token);
  else if (process.env.VERCEL) throw new Error("Storage isn't configured: connect an Upstash Redis (KV) database.");
  else kv = new FileKV(process.env.KV_FILE || join(process.cwd(), ".data", "kv.json"));
  return kv;
}

/** Read-modify-write a JSON value. */
export async function getJSON<T>(key: string): Promise<T | null> {
  const raw = await getKV().get(key);
  return raw ? (JSON.parse(raw) as T) : null;
}
export function setJSON(key: string, value: unknown, ttlSec?: number) {
  return getKV().set(key, JSON.stringify(value), ttlSec);
}
