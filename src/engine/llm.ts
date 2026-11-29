import type { Action, Catalogue, ConversationState, ItemRef, Qty, RejectReason, Unit } from "./types";
import type { Extractor } from "./session";
import { deliveryDue, validCharge } from "./delivery";

// LLM extraction behind a small provider interface. The model sees the
// catalogue, the current order and recent transcript, and returns the same
// action vocabulary the rule-based extractor produces, so the reducer, bill
// and insights code are shared. Output is validated; anything malformed moves
// on to the next configured provider, and when every provider fails the
// session falls back to the rule-based extractor for that line.

export interface LlmClient {
  readonly name: string;
  complete(system: string, user: string): Promise<string>;
}

/**
 * Supported providers, in default fallback order. cloudflare, groq, openrouter and custom
 * speak the OpenAI chat-completions dialect; gemini and anthropic use their native APIs.
 */
export const LLM_PROVIDERS = ["cloudflare", "gemini", "groq", "openrouter", "custom", "anthropic"] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

export interface LlmTarget {
  provider: LlmProvider;
  model: string;
}

export interface LlmConfig {
  /** First provider tried; null means rule-based extraction only. */
  provider: LlmProvider | null;
  model: string | null;
  /** Every provider tried for a line, in order, before the rule-based extractor. */
  chain: LlmTarget[];
  /** Human-readable status for the UI, e.g. "key not set". */
  message: string;
}

export const DEFAULT_MODELS: Record<LlmProvider, string> = {
  // Open-weight Gemma 4 MoE (4B active). Measured on Workers AI with thinking off: 30-40 Neurons and
  // about 1 s a line, so the free 10,000 Neurons a day cover roughly 250-330 lines.
  // @cf/qwen/qwen3.8-27b also works.
  cloudflare: "@cf/google/gemma-4-26b-a4b-it",
  gemini: "gemini-3.5-flash-lite",
  groq: "openai/gpt-oss-120b",
  openrouter: "google/gemma-4-26b-a4b-it:free",
  custom: "",
  anthropic: "claude-haiku-5-5",
};

/** Env vars each provider needs, and the one naming its model. */
const PROVIDER_ENV: Record<LlmProvider, { keys: string[]; model: string }> = {
  cloudflare: { keys: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"], model: "CLOUDFLARE_MODEL" },
  gemini: { keys: ["GEMINI_API_KEY"], model: "GEMINI_MODEL" },
  groq: { keys: ["GROQ_API_KEY"], model: "GROQ_MODEL" },
  openrouter: { keys: ["OPENROUTER_API_KEY"], model: "OPENROUTER_MODEL" },
  // LLM_API_KEY is optional: a local Ollama or llama.cpp server needs none.
  custom: { keys: ["LLM_BASE_URL", "LLM_MODEL"], model: "LLM_MODEL" },
  anthropic: { keys: ["ANTHROPIC_API_KEY"], model: "ANTHROPIC_MODEL" },
};

const ALIASES: Record<string, LlmProvider> = {
  cf: "cloudflare",
  "workers-ai": "cloudflare",
  google: "gemini",
  "ai-studio": "gemini",
  openai: "custom",
  claude: "anthropic",
};

type Env = Record<string, string | undefined>;

/** A real value, not blank and not an untouched .env.example placeholder ("your-...-key"). */
export function envSet(v: string | undefined): boolean {
  const t = v?.trim();
  return !!t && !/^your-/i.test(t);
}

function configured(p: LlmProvider, env: Env): boolean {
  return PROVIDER_ENV[p].keys.every((k) => envSet(env[k]));
}

function modelFor(p: LlmProvider, env: Env): string {
  return env[PROVIDER_ENV[p].model]?.trim() || DEFAULT_MODELS[p];
}

function missingKeys(p: LlmProvider, env: Env): string[] {
  return PROVIDER_ENV[p].keys.filter((k) => !envSet(env[k]));
}

/**
 * Build the provider chain from env. By default every configured provider is tried in
 * LLM_PROVIDERS order. PAKKA_LLM_PROVIDER forces one provider ("gemini"), an order
 * ("cloudflare,gemini"), or no LLM at all ("rules").
 */
export function resolveLlmConfig(env: Env): LlmConfig {
  const raw = env.PAKKA_LLM_PROVIDER?.trim().toLowerCase() ?? "";
  const names = raw ? raw.split(/[\s,>]+/).filter(Boolean) : [];
  const none = (message: string): LlmConfig => ({ provider: null, model: null, chain: [], message });
  if (names.some((n) => n === "rules" || n === "none")) {
    return none("LLM disabled (PAKKA_LLM_PROVIDER=rules): using rule-based extraction");
  }
  let wanted: LlmProvider[];
  if (names.length) {
    const unknown = names.filter((n) => !(LLM_PROVIDERS as readonly string[]).includes(ALIASES[n] ?? n));
    if (unknown.length) return none(`unknown PAKKA_LLM_PROVIDER ${unknown.join(", ")}: using rule-based extraction`);
    wanted = [...new Set(names.map((n) => (ALIASES[n] ?? n) as LlmProvider))];
  } else {
    wanted = [...LLM_PROVIDERS];
  }
  const chain = wanted.filter((p) => configured(p, env)).map((p) => ({ provider: p, model: modelFor(p, env) }));
  if (!chain.length) {
    const missing = names.length ? wanted.flatMap((p) => missingKeys(p, env)) : ["CLOUDFLARE_API_TOKEN", "GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "LLM_BASE_URL", "ANTHROPIC_API_KEY"];
    return none(
      names.length
        ? `${missing.join(", ")} key not set: using rule-based extraction`
        : `LLM key not set (${missing.join(", ")}): using rule-based extraction`,
    );
  }
  const order = [...chain.map((t) => t.provider), "rules"].join(", then ");
  return {
    provider: chain[0].provider,
    model: chain[0].model,
    chain,
    message: `LLM extraction: ${order} (${chain.map((t) => t.model).join("; ")})`,
  };
}

/** An HTTP failure from a provider, kept typed so the chain can cool a rate-limited provider down. */
export class LlmHttpError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
    /** Seconds from a Retry-After header, when the provider sent one. */
    readonly retryAfter?: number,
  ) {
    super(`${provider} HTTP ${status}`);
  }
}

function httpError(provider: string, res: Response): LlmHttpError {
  const ra = Number(res.headers.get("retry-after"));
  return new LlmHttpError(provider, res.status, Number.isFinite(ra) && ra > 0 ? ra : undefined);
}

/** Per-request timeout. Workers AI takes 3-9 s for a line (measured); a stuck provider should not hold the call. */
export const LLM_TIMEOUT_MS = 20000;
/** Room for the largest observed reply (~120 tokens) without letting a runaway answer burn quota. */
export const LLM_MAX_TOKENS = 512;

/**
 * Drop reasoning a "thinking" model writes before its answer, so it cannot break JSON parsing:
 * "<think>...</think>{json}" keeps "{json}"; an unclosed "<think>..." (cut off by max_tokens) leaves nothing.
 */
export function stripReasoning(text: string): string {
  let t = text;
  const close = t.lastIndexOf("</think>");
  if (close >= 0) t = t.slice(close + "</think>".length);
  const open = t.indexOf("<think>");
  if (open >= 0) t = t.slice(0, open);
  return t.trim();
}

export interface OpenAiCompatibleOptions {
  /** Label used in transcripts and warnings, e.g. "cloudflare". */
  provider: string;
  /** Base URL up to (not including) /chat/completions. */
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** Provider-specific request fields (e.g. reasoning_effort); dropped with response_format on a 400. */
  extraBody?: Record<string, unknown>;
  /** Append Qwen3's "/no_think" switch so a hybrid reasoning model answers directly. */
  noThink?: boolean;
  timeoutMs?: number;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Any OpenAI chat-completions endpoint: Cloudflare Workers AI, Groq, OpenRouter, Google AI Studio's
 * OpenAI layer, Ollama, vLLM, llama.cpp. JSON mode is requested; if the endpoint rejects the optional
 * fields with a 400, the call is retried once without them and they stay off for this client.
 */
export function openAiCompatibleClient(o: OpenAiCompatibleOptions): LlmClient {
  const fetchImpl = o.fetchImpl ?? fetch;
  const url = `${o.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  let optional = true;
  const send = (system: string, user: string, signal: AbortSignal) =>
    fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) },
      body: JSON.stringify({
        model: o.model,
        temperature: 0,
        max_tokens: o.maxTokens ?? LLM_MAX_TOKENS,
        messages: [
          { role: "system", content: system },
          { role: "user", content: o.noThink ? `${user}\n/no_think` : user },
        ],
        ...(optional ? { response_format: { type: "json_object" }, ...o.extraBody } : {}),
      }),
      signal,
    });
  return {
    name: `${o.provider}:${o.model}`,
    async complete(system, user) {
      // One deadline for the whole call, so the retry below cannot double a slow provider's time.
      const signal = AbortSignal.timeout(o.timeoutMs ?? LLM_TIMEOUT_MS);
      let res = await send(system, user, signal);
      if (res.status === 400 && optional) {
        optional = false;
        res = await send(system, user, signal);
      }
      if (!res.ok) throw httpError(o.provider, res);
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
      const content = data.choices?.[0]?.message?.content;
      // Some servers return content as an array of parts; reasoning_content and similar fields are ignored.
      const text = Array.isArray(content)
        ? content.map((p) => (typeof p === "string" ? p : typeof p?.text === "string" ? p.text : "")).join("")
        : typeof content === "string"
          ? content
          : "";
      return stripReasoning(text);
    },
  };
}

export function anthropicClient(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): LlmClient {
  return {
    name: `anthropic:${model}`,
    async complete(system, user) {
      const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, max_tokens: 1024, system, messages: [{ role: "user", content: user }] }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw httpError("anthropic", res);
      const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
      return (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    },
  };
}

export function geminiClient(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): LlmClient {
  // Open-weight Gemma models on AI Studio take no system instruction and no JSON mode,
  // so the brief is sent as the first part of the user turn instead.
  const gemma = /^gemma/i.test(model);
  return {
    name: `gemini:${model}`,
    async complete(system, user) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(
          gemma
            ? { contents: [{ role: "user", parts: [{ text: `${system}\n\n${user}` }] }], generationConfig: { temperature: 0 } }
            : {
                systemInstruction: { parts: [{ text: system }] },
                contents: [{ role: "user", parts: [{ text: user }] }],
                generationConfig: { responseMimeType: "application/json", temperature: 0 },
              },
        ),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw httpError("gemini", res);
      const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      return stripReasoning(parts.filter((p) => !p.thought).map((p) => p.text ?? "").join(""));
    },
  };
}

/** One client for a provider and model, using that provider's keys from env. */
export function clientFor(target: LlmTarget, env: Env, fetchImpl?: typeof fetch): LlmClient {
  const key = (k: string) => env[k]?.trim() ?? "";
  const { provider, model } = target;
  const timeoutMs = Number(env.LLM_TIMEOUT_MS) > 0 ? Number(env.LLM_TIMEOUT_MS) : undefined;
  const qwen3 = /qwen3/i.test(model);
  // Reasoning models: ask for the cheapest reasoning so the reply is the JSON, not an essay.
  const reasoning = /gpt-oss/i.test(model) ? { reasoning_effort: "low" } : undefined;
  // Hybrid thinking models (Gemma 4, Qwen3) think by default; this chat-template switch turns it off on
  // Workers AI, vLLM and SGLang. Measured on Workers AI: Gemma 4 spent all 512 tokens thinking without it.
  const thinkingOff = { chat_template_kwargs: { enable_thinking: false } };
  const common = { provider, model, timeoutMs, fetchImpl, extraBody: reasoning };
  switch (provider) {
    case "cloudflare":
      return openAiCompatibleClient({
        ...common,
        baseUrl: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(key("CLOUDFLARE_ACCOUNT_ID"))}/ai/v1`,
        apiKey: key("CLOUDFLARE_API_TOKEN"),
        extraBody: { ...thinkingOff, ...reasoning },
      });
    case "groq":
      return openAiCompatibleClient({
        ...common,
        baseUrl: "https://api.groq.com/openai/v1",
        apiKey: key("GROQ_API_KEY"),
        // Groq's Qwen3 turns thinking off with reasoning_effort "none".
        extraBody: qwen3 ? { reasoning_effort: "none" } : reasoning,
      });
    case "openrouter":
      // OpenRouter's normalised switch for thinking models.
      return openAiCompatibleClient({ ...common, baseUrl: "https://openrouter.ai/api/v1", apiKey: key("OPENROUTER_API_KEY"), extraBody: reasoning ?? { reasoning: { enabled: false } } });
    case "custom":
      // Ollama ignores chat_template_kwargs, so Qwen3 there also gets its /no_think soft switch.
      return openAiCompatibleClient({
        ...common,
        baseUrl: key("LLM_BASE_URL"),
        apiKey: envSet(env.LLM_API_KEY) ? key("LLM_API_KEY") : undefined,
        noThink: qwen3,
        extraBody: { ...thinkingOff, ...reasoning },
      });
    case "gemini":
      return geminiClient(key("GEMINI_API_KEY"), model, fetchImpl);
    case "anthropic":
      return anthropicClient(key("ANTHROPIC_API_KEY"), model, fetchImpl);
  }
}

/** Clients for every provider in the configured chain, in order. */
export function clientsFromConfig(cfg: LlmConfig, env: Env, fetchImpl?: typeof fetch): LlmClient[] {
  return cfg.chain.map((t) => clientFor(t, env, fetchImpl));
}

export const SYSTEM_PROMPT = `You follow a phone call between a buyer and an Indian shopkeeper (Hindi, Hinglish, Marathi-English, sometimes Devanagari).
For the NEWEST line only, output the order-taking actions it implies, as JSON: {"actions": [...]}.
Action types (use catalogue ids in skuIds; several ids when the words fit several products):
- {"type":"browse","category":"<category id>","skuIds":[...],"label":"<words>"}  buyer asks what is available ("rice mein kya kya hai")
- {"type":"ask","ref":REF,"qty":QTY?}  buyer asks about / mentions a product without committing
- {"type":"confirm","ref":REF,"qty":QTY?}  buyer commits to a product ("de do", "chahiye", a list with quantities)
- {"type":"reject","ref":REF,"reason":"price"|"changed-mind"|"swapped"|"declined-substitute"|"other"}  buyer drops a product ("nahi", "mehenga hai", "X ki jagah Y"). When the buyer refuses what the seller offered in place of an out-of-stock product but still wants that product ("nahi, mujhe wahi brand chahiye"), reject only the substitute (ref = the product the seller offered instead) with reason "declined-substitute"; the out-of-stock product still wanted is not rejected
- {"type":"set_qty","ref":REF,"qty":QTY}  buyer corrects a quantity ("5 nahi, 10 kilo kar do")
- {"type":"accept_focus","qty":QTY?} / {"type":"reject_focus","reason":...}  buyer says "chalega"/"nahi" without naming the product (refers to what the seller just offered or what was last discussed)
- {"type":"suggest","skuIds":[...]}  seller mentions or offers products (seller lines never confirm anything)
- {"type":"unknown_product","label":"<words>","qty":QTY?,"asked":bool}  buyer wants something not in the catalogue
- {"type":"readback"}  seller reads the order back ("toh final ...")
- {"type":"agree"}  buyer accepts the read-back / says that is all ("haan sahi hai", "bas itna hi")
Mol-bhav (bargaining). PRICE = rupees per base unit (per kg / litre / packet / piece) as a number. REF? = optional REF; omit it when the item is not named (the item being bargained over is used):
- {"type":"price_ask","ref":REF?,"price":PRICE?}  buyer asks for a lower price ("thoda kam karo", "58 mein do", "doosri dukaan mein 55 hai", "thoda kami kara"); price = the rate the buyer wants or quotes from another shop
- {"type":"price_offer","ref":REF?,"price":PRICE}  seller agrees to a specific lower rate ("chalo 58 laga deta hoon", "theek hai 60", "aapke liye 155"). Omit price only when the seller simply agrees to the buyer's asked price
- {"type":"price_refuse","ref":REF?}  seller will not go lower ("nahi, fixed rate hai", "kam nahi hoga")
- {"type":"price_accept","ref":REF?,"price":PRICE?}  buyer accepts the seller's offered rate ("theek hai, 58 pakka"). Use this, not agree/accept_focus, when the buyer's yes answers a price offer
A price only changes when the seller offers a specific lower rate AND the buyer accepts it in their next line; a buyer's demand alone or a seller's refusal changes nothing. Never put a price into a QTY: "58 mein do" is a price ask, not 58 units. Quoting the list price is not an offer.
Delivery charge (one figure in rupees for the whole order; RUPEES = number, 0 = free delivery). Delivery talk is never a product, a QTY, agree or accept_focus:
- {"type":"delivery_set","price":RUPEES}  seller states (or explicitly raises) the delivery charge ("delivery charge 30 rupaye lagega")
- {"type":"delivery_ask","price":RUPEES?}  buyer disputes the delivery charge ("delivery free kar do" = 0, "delivery charge kam karo", "delivery 10 mein karo")
- {"type":"delivery_offer","price":RUPEES?}  seller comes down on delivery ("chalo 20 rupaye delivery", "theek hai free kar deta hoon" = 0). Omit price only when the seller agrees to the buyer's asked figure
- {"type":"delivery_refuse"}  seller keeps the delivery charge ("nahi, delivery charge lagega")
- {"type":"delivery_accept","price":RUPEES?}  buyer says yes to the seller's delivery figure
"delivery charge kitna?" alone is a question: no action. The seller's last figure is the one billed; an offer never raises the charge.
REF = {"label":"<words as spoken>","skuIds":["id",...],"categoryOnly":bool?,"category":"<category id>"?} (always an object with skuIds, never a bare id)
QTY = {"value":number,"unit":"kg"|"gram"|"litre"|"packet"|"piece"|"bori"|"dabba"} (omit unit if none was said)
Numbers followed by rupaye/rs are prices, not quantities. Output only compact JSON on one line, no prose; {"actions":[]} when the line implies nothing.`;

function catalogueBrief(catalogue: Catalogue): string {
  return catalogue.skus
    .map((s) => `${s.id} | ${s.name} | ${s.category} | ${s.aliases.join(", ")} | ${s.stock > 0 ? "in stock" : "OUT OF STOCK"} | ₹${s.price.retail} retail / ₹${s.price.wholesale} wholesale per ${s.baseUnit}`)
    .join("\n");
}

const systemPrompts = new WeakMap<Catalogue, string>();

/**
 * The instructions plus the catalogue. Both are the same on every line of every call, so they
 * form one fixed prefix that providers with prompt caching (Gemini, Groq, OpenRouter, Workers AI)
 * can reuse; only the short per-line part in buildUserPrompt changes.
 */
export function systemPromptFor(catalogue: Catalogue): string {
  let s = systemPrompts.get(catalogue);
  if (!s) {
    s = [
      SYSTEM_PROMPT,
      `CATALOGUE (id | name | category | aliases | stock | list rate):\n${catalogueBrief(catalogue)}`,
      `CATEGORIES: ${catalogue.categories.map((c) => c.id).join(", ")}`,
    ].join("\n\n");
    systemPrompts.set(catalogue, s);
  }
  return s;
}

function orderBrief(state: ConversationState): string {
  if (!state.candidates.length) return "(empty)";
  return state.candidates
    .map((c) => {
      const deal =
        c.agreedRate !== undefined
          ? ` agreed rate ${c.agreedRate} (list ${c.listRate})`
          : c.bargain?.status === "offered"
            ? ` seller offered ${c.bargain.offered}, waiting for buyer`
            : c.bargain?.status === "asked"
              ? ` buyer asked for less${c.bargain.asked ? ` (${c.bargain.asked})` : ""}`
              : "";
      return `${c.label} [${c.skuId ?? c.options?.join("/") ?? "unknown"}] ${c.state}${c.qty ? ` ${c.qty.value} ${c.qty.unit ?? ""}` : ""}${deal}`;
    })
    .join("\n");
}

function deliveryBrief(state: ConversationState): string {
  const d = state.delivery;
  if (!d) return "none stated";
  const rs = (n: number) => (n === 0 ? "free" : `₹${n}`);
  const asked = d.asked !== undefined ? ` (asked ${rs(d.asked)})` : "";
  if (d.status === "disputed") return `${rs(deliveryDue(d)!)}, buyer disputes${asked}`;
  if (d.status === "settled") return `${rs(d.agreed!)} settled (stated ${rs(d.charge)})`;
  if (d.status === "refused") return `${rs(deliveryDue(d)!)}, seller refused to lower${asked}`;
  return rs(d.charge);
}

/** Longest newest line sent to the model; a spoken order line is far shorter. Keeps a pasted essay from spending the quota. */
export const PROMPT_LINE_CHARS = 300;
/** Longest earlier line kept as context. */
export const PROMPT_RECENT_CHARS = 150;

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t);

/** The per-line part of the prompt; the catalogue lives in systemPromptFor. */
export function buildUserPrompt(state: ConversationState, speaker: string, text: string): string {
  const recent = state.transcript
    .slice(-8)
    .map((l) => `${l.speaker}: ${clip(l.text, PROMPT_RECENT_CHARS)}`)
    .join("\n");
  return [
    `ORDER SO FAR (phase: ${state.phase}):\n${orderBrief(state)}`,
    `DELIVERY CHARGE: ${deliveryBrief(state)}`,
    `RECENT LINES:\n${recent || "(call just started)"}`,
    `NEWEST LINE -> ${speaker}: ${clip(text, PROMPT_LINE_CHARS)}`,
  ].join("\n\n");
}

/** A spoken quantity above this is a mishearing or a prank, never an order line. */
const MAX_QTY_VALUE = 100_000;
/** Longest name kept for a product not in the catalogue (it is shown on the shared insights view). */
const MAX_LABEL_CHARS = 40;

const UNITS = new Set<Unit>(["kg", "gram", "litre", "packet", "piece", "bori", "dabba"]);
const REASONS = new Set<RejectReason>(["price", "changed-mind", "swapped", "declined-substitute", "other"]);

/** Omitted qty -> undefined; a supplied but invalid qty throws so the line falls back to rules. */
function vQty(q: unknown): Qty | undefined {
  if (q === undefined || q === null) return undefined;
  if (typeof q !== "object") throw new Error(`invalid qty ${JSON.stringify(q)}`);
  const o = q as { value?: unknown; unit?: unknown };
  const value = typeof o.value === "string" && o.value.trim() ? Number(o.value) : o.value;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > MAX_QTY_VALUE) throw new Error(`invalid qty ${JSON.stringify(q)}`);
  if (o.unit === undefined || o.unit === null || o.unit === "") return { value };
  if (typeof o.unit !== "string" || !UNITS.has(o.unit as Unit)) throw new Error(`unsupported unit ${JSON.stringify(o.unit)}`);
  return { value, unit: o.unit as Unit };
}

function vRef(r: unknown, catalogue: Catalogue): ItemRef | null {
  // A bare SKU id ("dal-toor") is unambiguous; anything else that is not an object is not a ref.
  if (typeof r === "string") return catalogue.skus.some((s) => s.id === r) ? vRef({ label: r, skuIds: [r] }, catalogue) : null;
  if (!r || typeof r !== "object") return null;
  const o = r as { label?: unknown; skuIds?: unknown; categoryOnly?: unknown; category?: unknown };
  const known = new Set(catalogue.skus.map((s) => s.id));
  // Every id must be a real SKU: dropping an invented one could turn an ambiguous ref into a confident one.
  if (!Array.isArray(o.skuIds) || !o.skuIds.length || !o.skuIds.every((x) => typeof x === "string" && known.has(x))) return null;
  const ids = o.skuIds as string[];
  const cats = new Set(ids.map((id) => catalogue.skus.find((s) => s.id === id)!.category));
  return {
    label: typeof o.label === "string" && o.label ? o.label : ids[0],
    skuIds: catalogue.skus.filter((s) => ids.includes(s.id)).map((s) => s.id),
    categoryOnly: o.categoryOnly === true || undefined,
    category: cats.size === 1 ? [...cats][0] : undefined,
  };
}

/** Omitted price -> undefined; a supplied price must be a positive finite number (string digits allowed). */
function vPrice(p: unknown): number | undefined | null {
  if (p === undefined || p === null) return undefined;
  const n = typeof p === "string" && p.trim() ? Number(p.replace(/[₹,\s]/g, "")) : p;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

/** Omitted ref -> undefined (the reducer uses the item under negotiation); a supplied ref must be valid. */
function vOptRef(r: unknown, catalogue: Catalogue): ItemRef | undefined | null {
  if (r === undefined || r === null) return undefined;
  return vRef(r, catalogue);
}

/** Omitted -> undefined; a supplied delivery charge must be a sane rupee amount, 0 (free) allowed. */
function vCharge(p: unknown): number | undefined | null {
  if (p === undefined || p === null) return undefined;
  const n = typeof p === "string" && p.trim() ? Number(p.replace(/[₹,\s]/g, "")) : p;
  return validCharge(n) ? n : null;
}

/** Action types a seller line may produce; the rest only come from the buyer. */
const SELLER_ONLY = new Set<Action["type"]>(["price_offer", "price_refuse", "delivery_set", "delivery_offer", "delivery_refuse"]);
const SELLER_ACTIONS = new Set<Action["type"]>(["suggest", "readback", ...SELLER_ONLY]);
/** Seller actions a buyer line can never produce (offering products and reading the order back are the shop's). */
const NOT_FROM_BUYER = SELLER_ACTIONS;

/**
 * A product name as the buyer said it, made safe for the shared insights view: letters, digits and
 * spaces only (any script), at most a few words. Model output is untrusted, and a prompt-injected
 * "product name" would otherwise be shown to every visitor.
 */
export function productLabel(raw: string): string {
  const words = raw
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  let label = "";
  for (const w of words) {
    const next = label ? `${label} ${w}` : w;
    if (next.length > MAX_LABEL_CHARS) break;
    label = next;
  }
  return label.toLowerCase();
}

export interface ParsedLlmActions {
  actions: Action[];
  /** Model actions that failed validation (unknown type, unknown SKU, bad quantity). */
  dropped: number;
}

/**
 * The action list from model output. Besides {"actions":[...]}, open-weight models (measured on Gemma 4)
 * sometimes send a bare [...] list, one unwrapped action {"type":...}, or {} for a line with nothing to do.
 */
function actionList(raw: string): unknown[] {
  const arr = raw.trimStart().startsWith("[");
  const start = raw.indexOf(arr ? "[" : "{");
  const end = raw.lastIndexOf(arr ? "]" : "}");
  if (start < 0 || end <= start) throw new Error("no JSON in model output");
  const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
  if (Array.isArray(parsed)) return parsed;
  const o = parsed as { actions?: unknown; type?: unknown } | null;
  if (!o || typeof o !== "object") throw new Error("model output has no actions array");
  if (Array.isArray(o.actions)) return o.actions;
  if (typeof o.type === "string" && o.actions === undefined) return [o];
  if (Object.keys(o).length === 0) return [];
  throw new Error("model output has no actions array");
}

/** Validate untrusted model output into engine actions. Throws if there is no usable JSON. */
export function parseLlmActions(output: string, catalogue: Catalogue): ParsedLlmActions {
  const raw = stripReasoning(output);
  const list = actionList(raw);
  const out: Action[] = [];
  for (const a of list as Array<Record<string, unknown>>) {
    if (!a || typeof a !== "object") continue;
    const reason = (REASONS.has(a.reason as RejectReason) ? a.reason : "other") as RejectReason;
    switch (a.type) {
      case "browse": {
        const ids = Array.isArray(a.skuIds) ? a.skuIds.filter((x): x is string => typeof x === "string" && catalogue.skus.some((s) => s.id === x)) : [];
        const category = typeof a.category === "string" ? a.category : "";
        const skuIds = ids.length ? ids : catalogue.skus.filter((s) => s.category === category).map((s) => s.id);
        if (skuIds.length) out.push({ type: "browse", category, skuIds, label: typeof a.label === "string" ? a.label : category });
        break;
      }
      case "ask":
      case "confirm": {
        const ref = vRef(a.ref, catalogue);
        if (ref) out.push({ type: a.type, ref, qty: vQty(a.qty) });
        break;
      }
      case "reject": {
        const ref = vRef(a.ref, catalogue);
        // A substitute is offered because it is in stock: "declining" an out-of-stock product as a
        // substitute means the model aimed at the product the buyer still wants, so the action is invalid.
        const misaimed = reason === "declined-substitute" && ref?.skuIds.every((id) => catalogue.skus.find((s) => s.id === id)!.stock <= 0);
        if (ref && !misaimed) out.push({ type: "reject", ref, reason });
        break;
      }
      case "set_qty": {
        const ref = vRef(a.ref, catalogue);
        const qty = vQty(a.qty);
        if (ref && qty) out.push({ type: "set_qty", ref, qty });
        break;
      }
      case "accept_focus":
        out.push({ type: "accept_focus", qty: vQty(a.qty) });
        break;
      case "reject_focus":
        out.push({ type: "reject_focus", reason });
        break;
      case "set_focus_qty": {
        const qty = vQty(a.qty);
        if (qty) out.push({ type: "set_focus_qty", qty });
        break;
      }
      case "suggest": {
        const ids = Array.isArray(a.skuIds) ? a.skuIds.filter((x): x is string => typeof x === "string" && catalogue.skus.some((s) => s.id === x)) : [];
        if (ids.length) out.push({ type: "suggest", skuIds: ids });
        break;
      }
      case "unknown_product": {
        const label = typeof a.label === "string" ? productLabel(a.label) : "";
        if (label) out.push({ type: "unknown_product", label, qty: vQty(a.qty), asked: a.asked === true });
        break;
      }
      case "readback":
        out.push({ type: "readback" });
        break;
      case "agree":
        out.push({ type: "agree" });
        break;
      case "price_ask":
      case "price_offer":
      case "price_accept": {
        const ref = vOptRef(a.ref, catalogue);
        const price = vPrice(a.price);
        if (ref === null || price === null) break;
        out.push({ type: a.type, ref, price });
        break;
      }
      case "price_refuse": {
        const ref = vOptRef(a.ref, catalogue);
        if (ref !== null) out.push({ type: "price_refuse", ref });
        break;
      }
      case "delivery_set": {
        const price = vCharge(a.price);
        if (price !== null && price !== undefined) out.push({ type: "delivery_set", price });
        break;
      }
      case "delivery_ask":
      case "delivery_offer":
      case "delivery_accept": {
        const price = vCharge(a.price);
        if (price !== null) out.push({ type: a.type, price });
        break;
      }
      case "delivery_refuse":
        out.push({ type: "delivery_refuse" });
        break;
    }
  }
  return { actions: out, dropped: list.length - out.length };
}

/** How long to skip a provider after a failure, so a spent free quota does not add latency to every line. */
function cooldownMs(err: unknown): number {
  if (err instanceof LlmHttpError) {
    if (err.status === 429) return Math.min(err.retryAfter ?? 60, 600) * 1000;
    if (err.status === 401 || err.status === 403) return 600_000;
    if (err.status >= 500) return 20_000;
    return 0;
  }
  const name = (err as Error | undefined)?.name;
  return name === "TimeoutError" || name === "AbortError" ? 20_000 : 0;
}

const g = globalThis as unknown as { __pakkaLlmCooldowns?: Map<string, number> };
const sharedCooldowns = (g.__pakkaLlmCooldowns ??= new Map<string, number>());

/** Providers currently skipped after a rate limit or outage: client name -> epoch ms when they are retried. */
export function llmCooldowns(now = Date.now()): Record<string, number> {
  return Object.fromEntries([...sharedCooldowns].filter(([, until]) => until > now));
}

export function resetLlmCooldowns(): void {
  sharedCooldowns.clear();
}

export interface LlmExtractorOptions {
  now?: () => number;
  /** Stop trying further providers once a line has taken this long (ms); the rules extractor answers instead. */
  deadlineMs?: number;
  cooldowns?: Map<string, number>;
}

/**
 * Extract with one client, or a chain of them tried in order. A provider that errors (HTTP 429, 5xx,
 * timeout) or returns unusable output is skipped for that line and the next one is asked; when none
 * answers, extract throws and processUtterance falls back to the rule-based extractor.
 */
export function llmExtractor(clients: LlmClient | LlmClient[], opts: LlmExtractorOptions = {}): Extractor {
  const list = Array.isArray(clients) ? clients : [clients];
  const now = opts.now ?? Date.now;
  const cooldowns = opts.cooldowns ?? sharedCooldowns;
  const deadline = opts.deadlineMs ?? 25_000;
  return {
    name: list.map((c) => c.name).join(" > ") || "llm",
    async extract({ utterance, state, catalogue }) {
      const system = systemPromptFor(catalogue);
      const user = buildUserPrompt(state, utterance.speaker, utterance.text);
      const started = now();
      const failures: string[] = [];
      for (const client of list) {
        if ((cooldowns.get(client.name) ?? 0) > now()) {
          failures.push(`${client.name}: cooling down`);
          continue;
        }
        if (failures.length && now() - started > deadline) {
          failures.push(`${client.name}: skipped, line took over ${Math.round(deadline / 1000)}s`);
          continue;
        }
        try {
          const { actions, dropped } = parseLlmActions(await client.complete(system, user), catalogue);
          // Never half-apply a line: one bad action (e.g. a reject with an unknown SKU) could leave the
          // order inconsistent, so the whole line goes to the next provider (or the rules) instead.
          if (dropped > 0) throw new Error(`${dropped} model action(s) failed validation`);
          // Seller lines may only offer, read back or answer a bargain; never let a model confirm (or accept a
          // price) on the buyer's behalf, nor let a buyer line invent a seller's price offer.
          const allowed = utterance.speaker === "seller" ? actions.filter((a) => SELLER_ACTIONS.has(a.type)) : actions.filter((a) => !NOT_FROM_BUYER.has(a.type));
          return { actions: allowed, by: client.name };
        } catch (err) {
          const wait = cooldownMs(err);
          if (wait > 0) cooldowns.set(client.name, now() + wait);
          failures.push(list.length > 1 ? `${client.name}: ${(err as Error).message}` : (err as Error).message);
        }
      }
      throw new Error(failures.join("; "));
    },
  };
}
