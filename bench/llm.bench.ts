import { existsSync, writeFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { catalogue } from "../src/data/catalogue";
import { demoScripts } from "../src/data/scripts";
import {
  LLM_PROVIDERS,
  LlmHttpError,
  buildBill,
  clientFor,
  createConversation,
  insightsFromCall,
  llmExtractor,
  processTranscript,
  resolveLlmConfig,
  rulesExtractor,
  type ConversationState,
  type Extractor,
  type LlmClient,
  type LlmProvider,
  type LlmTarget,
} from "../src/engine";

// npm run bench:llm
// Runs all 24 demo-script lines through each configured provider and checks the outcomes
// tests/engine.test.ts pins for the rule-based extractor. Keys come from the shell, .env.local or .env.
//   BENCH_PROVIDERS=cloudflare,gemini      only these providers (default: every configured one)
//   BENCH_MODELS=cloudflare=@cf/google/gemma-4-26b-a4b-it,cloudflare=@cf/qwen/qwen3.8-27b
//                                          compare specific models (overrides BENCH_PROVIDERS)
//   BENCH_DELAY_MS=4000                    gap between calls (default per provider, to stay under free RPM)
//   BENCH_OUT=/path/results.json           also write the results as JSON
//   BENCH_STRICT=1                         fail unless every check passes with no line falling back to rules

for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);
const env = process.env;

/** Free-tier request rates: Gemini ~15 RPM, OpenRouter :free 20 RPM, Groq 30 RPM. */
const DEFAULT_GAP_MS: Record<LlmProvider, number> = { cloudflare: 0, gemini: 4500, groq: 2500, openrouter: 3500, custom: 0, anthropic: 0 };

function targets(): LlmTarget[] {
  if (env.BENCH_MODELS?.trim()) {
    return env.BENCH_MODELS.split(",").map((pair) => {
      const [provider, ...rest] = pair.trim().split("=");
      if (!(LLM_PROVIDERS as readonly string[]).includes(provider) || !rest.length) throw new Error(`BENCH_MODELS entry "${pair}" should be provider=model`);
      return { provider: provider as LlmProvider, model: rest.join("=") };
    });
  }
  return resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: env.BENCH_PROVIDERS ?? "" }).chain;
}

/** Why each provider is not being benchmarked, e.g. "GROQ_API_KEY key not set". */
function skipped(run: LlmTarget[]): Array<{ provider: LlmProvider; reason: string }> {
  return LLM_PROVIDERS.filter((p) => !run.some((t) => t.provider === p)).map((p) => {
    const cfg = resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: p });
    return { provider: p, reason: cfg.chain.length ? "not selected" : cfg.message.replace(/: using rule-based extraction$/, "") };
  });
}

/** The app rests a failing provider; the benchmark asks it every line, so one blip does not skip the next lines. */
class NoCooldowns extends Map<string, number> {
  override set(): this {
    return this;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Times each successful call, paces calls, and waits out a 429 (up to twice) so free RPM limits do not skew accuracy. */
function benchClient(inner: LlmClient, gapMs: number) {
  const latencies: number[] = [];
  let last = 0;
  let retries = 0;
  const client: LlmClient = {
    name: inner.name,
    async complete(system, user) {
      for (let attempt = 0; ; attempt++) {
        const wait = last + gapMs - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
        const t0 = performance.now();
        try {
          const out = await inner.complete(system, user);
          latencies.push(performance.now() - t0);
          return out;
        } catch (err) {
          if (err instanceof LlmHttpError && err.status === 429 && attempt < 2) {
            retries++;
            await sleep(Math.min((err.retryAfter ?? 20) * 1000, 65_000));
            continue;
          }
          throw err;
        }
      }
    },
  };
  return { client, latencies, retries: () => retries };
}

interface Check {
  name: string;
  ok: boolean;
  got: string;
}

function checksFor(id: "a" | "b" | "c", s: ConversationState): Check[] {
  const bill = buildBill(s, catalogue, { id: "BENCH", buyerName: "", buyerPhone: "", createdAt: "2026-12-01T10:00:00.000Z" });
  const c = (name: string, ok: boolean, got: unknown): Check => ({ name, ok, got: String(got) });
  if (id === "a") return [c("A total ₹15,430", bill.total === 15430, bill.total)];
  if (id === "b") {
    const kolam = s.candidates.find((x) => x.skuId === "rice-kolam");
    return [
      c("B total ₹803", bill.total === 803, bill.total),
      c("B saved ₹10", bill.saving === 10, bill.saving),
      c("B Kolam 10 kg", kolam?.state === "confirmed" && kolam.qty?.value === 10 && kolam.qty.unit === "kg", kolam ? `${kolam.state} ${kolam.qty?.value ?? "?"} ${kolam.qty?.unit ?? ""}` : "missing"),
    ];
  }
  const ev = insightsFromCall(s, catalogue, "2026-12-01T10:00:00.000Z");
  const lost = ev.filter((e) => e.kind === "lost_sale");
  const notStocked = ev.filter((e) => e.kind === "not_stocked").map((e) => e.label);
  return [
    c("C lost sale India Gate ₹750", lost.some((e) => e.skuId === "rice-india-gate" && e.value === 750), lost.map((e) => `${e.skuId} ₹${e.value}`).join(", ") || "none"),
    c("C Amul butter not stocked", notStocked.some((l) => /amul\s*butter/i.test(l)), notStocked.join(", ") || "none"),
  ];
}

interface Result {
  name: string;
  checks: Check[];
  passed: number;
  lines: number;
  /** Lines the model failed on, answered by the rule-based extractor instead. */
  fellBack: number;
  failures: string[];
  latencyMs: { p50: number; p95: number; max: number } | null;
  retries: number;
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]);
};

async function runAll(name: string, extractor: Extractor, latencies: number[] = [], retries = () => 0): Promise<Result> {
  const checks: Check[] = [];
  let lines = 0;
  let fellBack = 0;
  const failures: string[] = [];
  for (const sc of demoScripts) {
    const s = await processTranscript(createConversation(sc.buyerType), sc.lines, { catalogue, extractor, fallback: rulesExtractor });
    lines += s.transcript.length;
    if (extractor !== rulesExtractor) fellBack += s.transcript.filter((l) => l.extractor === "rules").length;
    failures.push(...s.warnings.filter((w) => / failed on line /.test(w)).map((w) => `[${sc.id}] ${w}`));
    checks.push(...checksFor(sc.id, s));
  }
  return {
    name,
    checks,
    passed: checks.filter((c) => c.ok).length,
    lines,
    fellBack,
    failures,
    latencyMs: latencies.length ? { p50: pct(latencies, 50), p95: pct(latencies, 95), max: Math.round(Math.max(...latencies)) } : null,
    retries: retries(),
  };
}

const results: Result[] = [];
const run = targets();

describe("LLM extraction benchmark (24 demo-script lines)", () => {
  it("rules baseline: the harness reproduces the engine test outcomes", async () => {
    const r = await runAll("rules (baseline)", rulesExtractor);
    results.push(r);
    expect(r.lines).toBe(24);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
  });

  for (const t of run) {
    it(`${t.provider}:${t.model}`, async () => {
      const gap = Number(env.BENCH_DELAY_MS) >= 0 && env.BENCH_DELAY_MS ? Number(env.BENCH_DELAY_MS) : DEFAULT_GAP_MS[t.provider];
      const b = benchClient(clientFor(t, env), gap);
      const r = await runAll(`${t.provider}:${t.model}`, llmExtractor(b.client, { cooldowns: new NoCooldowns(), deadlineMs: Infinity }), b.latencies, b.retries);
      results.push(r);
      if (env.BENCH_STRICT === "1") {
        expect(r.checks.filter((c) => !c.ok)).toEqual([]);
        expect(r.fellBack).toBe(0);
      }
    });
  }

  for (const s of skipped(run)) it.skip(`${s.provider}: ${s.reason}`, () => undefined);
});

afterAll(() => {
  const rows = results.map((r) => ({
    extractor: r.name,
    checks: `${r.passed}/${r.checks.length}`,
    "model lines": r.name.startsWith("rules") ? "-" : `${r.lines - r.fellBack}/${r.lines}`,
    "p50 ms": r.latencyMs?.p50 ?? "-",
    "p95 ms": r.latencyMs?.p95 ?? "-",
    "max ms": r.latencyMs?.max ?? "-",
    "429 retries": r.retries,
    failed: r.checks.filter((c) => !c.ok).map((c) => `${c.name} (got ${c.got})`).join("; ") || "-",
  }));
  console.log("\nPakka LLM benchmark: accuracy = outcome checks passed; model lines = lines the model answered without falling back to rules\n");
  console.table(rows);
  if (!run.length) console.log("No LLM provider configured: set keys (see .env.example) to benchmark them. Only the rules baseline ran.");
  for (const r of results) for (const f of r.failures.slice(0, 5)) console.log(`${r.name}: ${f}`);
  if (env.BENCH_OUT) writeFileSync(env.BENCH_OUT, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
});
