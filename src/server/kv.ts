import { envSet } from "../engine/llm";

// A tiny key-value interface for sessions, insights and rate-limit counters.
// With Upstash Redis REST env vars set (as Vercel's Upstash / KV integration
// provisions them), data survives serverless cold starts and is shared by every
// instance. Without them, an in-process map keeps the old behaviour, so docker
// compose with no keys and no .env still works.

export interface Kv {
  readonly kind: "memory" | "upstash";
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  /** Set only if absent (a lock). True when this call set it. */
  setNx(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** Delete only if the key still holds this value (releasing our own lock). */
  delIf(key: string, value: string): Promise<void>;
  /** Increment a counter; the TTL starts when the counter is created. */
  incr(key: string, ttlSec: number): Promise<number>;
  rpush(key: string, value: string, ttlSec: number): Promise<void>;
  lrange(key: string): Promise<string[]>;
}

type Env = Record<string, string | undefined>;

export function memoryKv(now: () => number = Date.now): Kv {
  const data = new Map<string, { value: string | string[]; until: number }>();
  const live = (key: string) => {
    const e = data.get(key);
    if (e && e.until <= now()) {
      data.delete(key);
      return undefined;
    }
    return e;
  };
  return {
    kind: "memory",
    async get(key) {
      const e = live(key);
      return typeof e?.value === "string" ? e.value : null;
    },
    async set(key, value, ttlSec) {
      data.set(key, { value, until: now() + ttlSec * 1000 });
    },
    async setNx(key, value, ttlMs) {
      if (live(key)) return false;
      data.set(key, { value, until: now() + ttlMs });
      return true;
    },
    async delIf(key, value) {
      if (live(key)?.value === value) data.delete(key);
    },
    async incr(key, ttlSec) {
      const e = live(key);
      const n = (e ? Number(e.value) : 0) + 1;
      data.set(key, { value: String(n), until: e?.until ?? now() + ttlSec * 1000 });
      return n;
    },
    async rpush(key, value, ttlSec) {
      const e = live(key);
      const list = Array.isArray(e?.value) ? e.value : [];
      list.push(value);
      data.set(key, { value: list, until: now() + ttlSec * 1000 });
    },
    async lrange(key) {
      const e = live(key);
      return Array.isArray(e?.value) ? [...e.value] : [];
    },
  };
}

type Command = Array<string | number>;

const RELEASE_LOCK = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/** Upstash Redis over its REST API (https://upstash.com/docs/redis/features/restapi): plain fetch, no SDK. */
export function upstashKv(url: string, token: string, fetchImpl: typeof fetch = fetch): Kv {
  const base = url.replace(/\/+$/, "");
  const call = async (path: string, body: unknown): Promise<unknown> => {
    const res = await fetchImpl(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`redis HTTP ${res.status}`);
    return res.json();
  };
  const one = async (cmd: Command): Promise<unknown> => {
    const r = (await call("", cmd.map(String))) as { result?: unknown; error?: string };
    if (r.error) throw new Error(`redis ${cmd[0]}: ${r.error}`);
    return r.result;
  };
  const many = async (cmds: Command[]): Promise<unknown[]> => {
    const r = (await call("/pipeline", cmds.map((c) => c.map(String)))) as Array<{ result?: unknown; error?: string }>;
    return r.map((x, i) => {
      if (x.error) throw new Error(`redis ${cmds[i][0]}: ${x.error}`);
      return x.result;
    });
  };
  return {
    kind: "upstash",
    async get(key) {
      const v = await one(["GET", key]);
      return typeof v === "string" ? v : null;
    },
    async set(key, value, ttlSec) {
      await one(["SET", key, value, "EX", ttlSec]);
    },
    async setNx(key, value, ttlMs) {
      return (await one(["SET", key, value, "PX", ttlMs, "NX"])) === "OK";
    },
    async delIf(key, value) {
      await one(["EVAL", RELEASE_LOCK, 1, key, value]);
    },
    async incr(key, ttlSec) {
      // Create with a TTL first (no-op if it exists), then INCR, which keeps the TTL.
      const [, n] = await many([["SET", key, "0", "EX", ttlSec, "NX"], ["INCR", key]]);
      return Number(n);
    },
    async rpush(key, value, ttlSec) {
      await many([["RPUSH", key, value], ["EXPIRE", key, ttlSec]]);
    },
    async lrange(key) {
      const v = await one(["LRANGE", key, 0, -1]);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    },
  };
}

/** Upstash's own names, or the KV_* names Vercel's storage integration sets. */
export function upstashEnv(env: Env): { url: string; token: string } | null {
  for (const [u, t] of [
    ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    ["KV_REST_API_URL", "KV_REST_API_TOKEN"],
  ]) {
    if (envSet(env[u]) && envSet(env[t])) return { url: env[u]!.trim(), token: env[t]!.trim() };
  }
  return null;
}

const g = globalThis as unknown as { __pakkaKv?: { sig: string; kv: Kv } };

/** The process-wide store: Upstash when configured, else an in-memory map (one per process). */
export function kvFromEnv(env: Env, fetchImpl?: typeof fetch): Kv {
  const up = upstashEnv(env);
  const sig = up ? `${up.url}|${up.token}` : "memory";
  if (g.__pakkaKv?.sig !== sig) g.__pakkaKv = { sig, kv: up ? upstashKv(up.url, up.token, fetchImpl) : memoryKv() };
  return g.__pakkaKv.kv;
}
