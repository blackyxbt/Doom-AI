import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FeedEntry } from "./feed";

/**
 * Storage for the public feed.
 *  - Production: an Upstash / Vercel KV Redis over REST (see redisRestCredentials for accepted env names).
 *  - Otherwise: a JSON file (FEED_FILE, default .data/public-feed.json). Fine for one long-running
 *    server; NOT durable on serverless hosts, where the filesystem is ephemeral.
 */
export interface FeedStore {
  list(limit: number, offset?: number): Promise<FeedEntry[]>;
  count(): Promise<number>;
  get(id: string): Promise<FeedEntry | null>;
  put(entry: FeedEntry): Promise<void>;
  remove(id: string): Promise<void>;
}

const MAX_ENTRIES = 5000;

// ---- file backend ------------------------------------------------------------------------------
class FileStore implements FeedStore {
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private path: string) {}

  private async read(): Promise<FeedEntry[]> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as FeedEntry[];
    } catch {
      return [];
    }
  }

  /** Serializes read-modify-write so concurrent requests don't clobber each other. */
  private mutate(fn: (all: FeedEntry[]) => FeedEntry[]): Promise<void> {
    const next = this.chain.then(async () => {
      const updated = fn(await this.read()).slice(0, MAX_ENTRIES);
      await mkdir(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.tmp`;
      await writeFile(tmp, JSON.stringify(updated));
      await rename(tmp, this.path);
    });
    this.chain = next.catch(() => {});
    return next;
  }

  async list(limit: number, offset = 0) {
    return (await this.read()).slice(offset, offset + limit);
  }
  async count() {
    return (await this.read()).length;
  }
  async get(id: string) {
    return (await this.read()).find((e) => e.id === id) ?? null;
  }
  put(entry: FeedEntry) {
    return this.mutate((all) =>
      [entry, ...all.filter((e) => e.id !== entry.id)].sort((a, b) => b.publishedAt - a.publishedAt),
    );
  }
  remove(id: string) {
    return this.mutate((all) => all.filter((e) => e.id !== id));
  }
}

// ---- Upstash Redis REST backend ----------------------------------------------------------------
class RedisStore implements FeedStore {
  private index = "feed";
  private items = "feed:items";
  constructor(private url: string, private token: string) {}

  private async cmd<T>(...args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const json = (await res.json()) as { result?: T; error?: string };
    if (!res.ok || json.error) throw new Error(`feed store: ${json.error ?? res.status}`);
    return json.result as T;
  }

  async list(limit: number, offset = 0) {
    const ids = await this.cmd<string[]>("ZREVRANGE", this.index, offset, offset + limit - 1);
    if (!ids.length) return [];
    const raw = await this.cmd<(string | null)[]>("HMGET", this.items, ...ids);
    return raw.filter((r): r is string => Boolean(r)).map((r) => JSON.parse(r) as FeedEntry);
  }
  count() {
    return this.cmd<number>("ZCARD", this.index);
  }
  async get(id: string) {
    const raw = await this.cmd<string | null>("HGET", this.items, id);
    return raw ? (JSON.parse(raw) as FeedEntry) : null;
  }
  async put(entry: FeedEntry) {
    await this.cmd("HSET", this.items, entry.id, JSON.stringify(entry));
    await this.cmd("ZADD", this.index, entry.publishedAt, entry.id);
  }
  async remove(id: string) {
    await this.cmd("ZREM", this.index, id);
    await this.cmd("HDEL", this.items, id);
  }
}

/**
 * Finds Redis REST credentials under any of the names Upstash and Vercel use:
 *  - UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   (Upstash console)
 *  - KV_REST_API_URL / KV_REST_API_TOKEN                 (Vercel integration, no prefix)
 *  - <PREFIX>_KV_REST_API_URL / <PREFIX>_KV_REST_API_TOKEN (Vercel integration with a custom prefix)
 * The read-only token is never used (the feed writes), and redis:// / rediss:// TCP URLs are ignored —
 * only the HTTPS REST endpoint works here.
 */
export function redisRestCredentials(env: Record<string, string | undefined> = process.env) {
  const isRestUrl = (v?: string) => Boolean(v && /^https:\/\//.test(v));
  const bySuffix = (suffix: string, accept: (k: string, v: string) => boolean) =>
    Object.entries(env).find(([k, v]) => k.endsWith(suffix) && v && accept(k, v))?.[1];

  const url = [env.UPSTASH_REDIS_REST_URL, env.KV_REST_API_URL].find(isRestUrl) ?? bySuffix("KV_REST_API_URL", (_, v) => isRestUrl(v));
  const token =
    env.UPSTASH_REDIS_REST_TOKEN ||
    env.KV_REST_API_TOKEN ||
    bySuffix("KV_REST_API_TOKEN", (k) => !k.includes("READ_ONLY"));
  return url && token ? { url, token } : null;
}

let store: FeedStore | undefined;
export function feedStore(): FeedStore {
  if (store) return store;
  const creds = redisRestCredentials();
  if (creds) {
    store = new RedisStore(creds.url, creds.token);
  } else if (process.env.VERCEL) {
    // Vercel's filesystem is read-only and per-instance: a file store would lose or reject every write.
    throw new Error("Public feed storage isn't configured: connect an Upstash Redis (KV) database to this project.");
  } else {
    store = new FileStore(process.env.FEED_FILE || join(process.cwd(), ".data", "public-feed.json"));
  }
  return store;
}
