import type { Kv } from "./kv";

// Per-visitor cap on LLM-extracted lines, so one visitor (or a script) cannot
// spend the shared free daily quota. Over the cap, lines still work: they go to
// the rule-based extractor, which costs nothing.

export interface RateLimit {
  /** LLM lines per visitor per minute; 0 = no limit. */
  perMinute: number;
  /** LLM lines per visitor per UTC day; 0 = no limit. */
  perDay: number;
}

export const DEFAULT_RATE_LIMIT: RateLimit = { perMinute: 20, perDay: 150 };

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
  };
}

export type RateDecision = { ok: true } | { ok: false; reason: string };

/** Count one LLM line for this visitor; ok:false once either window is over its limit. */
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
  return { ok: true };
}
