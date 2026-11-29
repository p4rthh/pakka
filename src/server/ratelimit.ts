import type { Kv } from "./kv";

// Caps on LLM-extracted lines, so one visitor (or a script) cannot spend the
// shared free daily quota, and every visitor together cannot either. Over a cap,
// lines still work: they go to the rule-based extractor, which costs nothing.

export interface RateLimit {
  /** LLM lines per visitor per minute; 0 = no limit. */
  perMinute: number;
  /** LLM lines per visitor per UTC day; 0 = no limit. */
  perDay: number;
  /**
   * LLM lines for all visitors together per UTC day; 0 = no limit. Kept under the free
   * provider allowance (Workers AI: 10,000 Neurons a day, roughly 250-330 short lines).
   */
  globalPerDay: number;
}

export const DEFAULT_RATE_LIMIT: RateLimit = { perMinute: 20, perDay: 40, globalPerDay: 200 };

type Env = Record<string, string | undefined>;

function num(v: string | undefined, dflt: number): number {
  if (v === undefined || v.trim() === "") return dflt;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : dflt;
}

export function rateLimitFromEnv(env: Env): RateLimit {
  return {
    perMinute: num(env.PAKKA_LLM_RATE_PER_MIN, DEFAULT_RATE_LIMIT.perMinute),
    perDay: num(env.PAKKA_LLM_RATE_PER_DAY, DEFAULT_RATE_LIMIT.perDay),
    globalPerDay: num(env.PAKKA_LLM_GLOBAL_PER_DAY, DEFAULT_RATE_LIMIT.globalPerDay),
  };
}

export type RateDecision = { ok: true } | { ok: false; reason: string };

/**
 * Count one LLM line for this visitor; ok:false once any window is over its limit. The shared
 * daily count is only taken for lines the visitor's own limits allow.
 */
export async function takeLlmLine(kv: Kv, visitor: string, limit: RateLimit, now = Date.now()): Promise<RateDecision> {
  const minute = Math.floor(now / 60_000);
  const day = new Date(now).toISOString().slice(0, 10);
  if (limit.perMinute > 0) {
    const n = await kv.incr(`pakka:rl:${visitor}:m:${minute}`, 120);
    if (n > limit.perMinute) return { ok: false, reason: `${limit.perMinute} lines a minute` };
  }
  if (limit.perDay > 0) {
    const n = await kv.incr(`pakka:rl:${visitor}:d:${day}`, 2 * 86_400);
    if (n > limit.perDay) return { ok: false, reason: `${limit.perDay} lines a day` };
  }
  if (limit.globalPerDay > 0) {
    const n = await kv.incr(`pakka:rl:global:d:${day}`, 2 * 86_400);
    if (n > limit.globalPerDay) return { ok: false, reason: `${limit.globalPerDay} lines a day across all visitors` };
  }
  return { ok: true };
}
