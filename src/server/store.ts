import { catalogue } from "../data/catalogue";
import {
  buildBill,
  buildPackingSlip,
  clientsFromConfig,
  confirmIssues,
  createConversation,
  insightsFromCall,
  llmCooldowns,
  llmExtractor,
  processUtterance,
  resolveLlmConfig,
  rulesExtractor,
  summarize,
  whatsappLink,
  whatsappText,
  type Bill,
  type BuyerType,
  type ConfirmIssue,
  type ConversationState,
  type Extractor,
  type InsightEvent,
  type PackingSlip,
  type TranscriptLine,
  type Utterance,
} from "../engine";
import { kvFromEnv, type Kv } from "./kv";
import { rateLimitFromEnv, takeLlmLine } from "./ratelimit";
import { SESSION_BUSY } from "./http";

// Session and insight store. Records live in a Kv: Upstash Redis when its env
// vars are set (so a call survives Vercel cold starts and instance hops), else
// an in-process map (one Node process holds all calls; restart clears them).
// Every change to a session runs under a per-session lock, so two lines said
// quickly, even when they reach different instances, are applied in order.

export type ExtractorMode = "auto" | "rules";

export interface Session {
  id: string;
  createdAt: string;
  buyerName: string;
  buyerPhone: string;
  mode: ExtractorMode;
  state: ConversationState;
  result?: ConfirmResult;
}

export interface ConfirmResult {
  bill: Bill;
  packingSlip: PackingSlip;
  whatsapp: { text: string; url: string };
}

type Env = Record<string, string | undefined>;

interface StoreDeps {
  env: Env;
  kv: Kv;
  fetchImpl?: typeof fetch;
  now: () => number;
}

let overrides: Partial<StoreDeps> | null = null;

/** Tests swap the env, Kv, fetch or clock; null restores process.env and the real store. */
export function setStoreDepsForTests(d: Partial<StoreDeps> | null): void {
  overrides = d;
}

function deps(): StoreDeps {
  const env = overrides?.env ?? process.env;
  return { env, kv: overrides?.kv ?? kvFromEnv(env), fetchImpl: overrides?.fetchImpl, now: overrides?.now ?? Date.now };
}

/** A call is kept for a day; insights for a week. */
const SESSION_TTL_SEC = 86_400;
const INSIGHTS_TTL_SEC = 8 * 86_400;
// A line can take up to ~45 s when a provider is slow (each provider gets LLM_TIMEOUT_MS, and the
// chain stops starting new ones after 25 s), so the lock outlives that with room for the Redis calls.
const LOCK_TTL_MS = 60_000;
const LOCK_WAIT_MS = 55_000;
/** Lines per call. A real call is a few dozen; past this the session (sent back on every line) gets too big. */
export const MAX_LINES = 300;

const sessionKey = (id: string) => `pakka:session:${id}`;
const ID_RE = /^[0-9a-f-]{36}$/i;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A few earlier calls today, so the insights view is not empty on first load. */
function seedInsights(): InsightEvent[] {
  const at = `${today()}T04:30:00.000Z`;
  const e = (x: Omit<InsightEvent, "at" | "seeded">): InsightEvent => ({ ...x, at, seeded: true });
  return [
    e({ kind: "lost_sale", buyerType: "household", skuId: "rice-india-gate", label: "India Gate Classic Basmati", brand: "India Gate", reason: "out of stock", qty: { value: 10, unit: "kg" }, value: 1500 }),
    e({ kind: "lost_sale", buyerType: "wholesaler", skuId: "dal-masoor", label: "Masoor Dal", brand: "Loose", reason: "out of stock", qty: { value: 25, unit: "kg" }, value: 2500 }),
    e({ kind: "lost_sale", buyerType: "household", skuId: "soap-dettol", label: "Dettol Soap", brand: "Dettol", reason: "out of stock", qty: { value: 4, unit: "piece" }, value: 208 }),
    e({ kind: "swap", buyerType: "household", skuId: "oil-freedom-sunflower", label: "Freedom Sunflower Oil", brand: "Freedom", chosenSkuId: "oil-fortune-sunflower", reason: "out of stock" }),
    e({ kind: "bargain", buyerType: "wholesaler", skuId: "rice-kolam", label: "Wada Kolam Rice", brand: "Wada", reason: "₹56 → ₹54/kg", qty: { value: 1, unit: "bori" }, value: 50 }),
    e({ kind: "not_stocked", buyerType: "household", label: "maggi", qty: { value: 4, unit: "packet" } }),
    e({ kind: "not_stocked", buyerType: "household", label: "maggi" }),
    e({ kind: "brand_ask", buyerType: "household", skuId: "rice-india-gate", label: "India Gate Classic Basmati", brand: "India Gate", reason: "asked" }),
    e({ kind: "brand_ask", buyerType: "household", skuId: "soap-dettol", label: "Dettol Soap", brand: "Dettol", reason: "asked" }),
  ];
}


async function load(kv: Kv, id: string): Promise<Session | undefined> {
  if (!ID_RE.test(id)) return undefined;
  const raw = await kv.get(sessionKey(id));
  return raw ? (JSON.parse(raw) as Session) : undefined;
}

function save(kv: Kv, session: Session): Promise<void> {
  return kv.set(sessionKey(session.id), JSON.stringify(session), SESSION_TTL_SEC);
}

const g = globalThis as unknown as { __pakkaQueues?: Map<string, Promise<unknown>> };
const queues = (g.__pakkaQueues ??= new Map<string, Promise<unknown>>());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run fn on the latest copy of a session, one change at a time: queued in this process,
 * and holding a Kv lock so another instance cannot interleave. undefined if there is no such session.
 */
async function withSession<T>(id: string, fn: (s: Session, d: StoreDeps) => Promise<T>): Promise<T | undefined> {
  // A malformed id is no session: answer before taking a lock on an arbitrary key.
  if (!ID_RE.test(id)) return undefined;
  const prev = queues.get(id) ?? Promise.resolve();
  const run = prev.then(async () => {
    const d = deps();
    const lockKey = `pakka:lock:${id}`;
    const token = crypto.randomUUID();
    const waitUntil = Date.now() + LOCK_WAIT_MS;
    while (!(await d.kv.setNx(lockKey, token, LOCK_TTL_MS))) {
      if (Date.now() > waitUntil) throw new Error(SESSION_BUSY);
      await sleep(100);
    }
    try {
      const session = await load(d.kv, id);
      return session ? await fn(session, d) : undefined;
    } finally {
      await d.kv.delIf(lockKey, token).catch(() => undefined);
    }
  });
  const tail = run.catch(() => undefined);
  queues.set(id, tail);
  void tail.then(() => {
    if (queues.get(id) === tail) queues.delete(id);
  });
  return run;
}

export function llmStatus() {
  const env = deps().env;
  return { ...resolveLlmConfig(env), rateLimit: rateLimitFromEnv(env), cooldowns: llmCooldowns() };
}

export function storageStatus() {
  const kind = deps().kv.kind;
  return {
    kind,
    message:
      kind === "upstash"
        ? "Sessions in Upstash Redis: calls survive restarts and serverless cold starts"
        : "Sessions in memory: a restart clears them (set UPSTASH_REDIS_REST_URL/TOKEN or KV_REST_API_URL/TOKEN to persist)",
  };
}

/** The extractor for this line: rules in demo mode, without keys, or once the visitor is over the LLM limit. */
async function extractorFor(session: Session, visitor: string | undefined, d: StoreDeps): Promise<{ extractor: Extractor; warning?: string }> {
  if (session.mode === "rules") return { extractor: rulesExtractor };
  const cfg = resolveLlmConfig(d.env);
  if (!cfg.chain.length) return { extractor: rulesExtractor };
  const verdict = await takeLlmLine(d.kv, visitor ?? `session-${session.id}`, rateLimitFromEnv(d.env), d.now()).catch(() => ({ ok: true }) as const);
  if (!verdict.ok) {
    return { extractor: rulesExtractor, warning: `LLM limit reached (${verdict.reason}): using rule-based extraction` };
  }
  return { extractor: llmExtractor(clientsFromConfig(cfg, d.env, d.fetchImpl)) };
}

export async function createSession(input: {
  buyerType?: BuyerType;
  buyerName?: string;
  buyerPhone?: string;
  mode?: ExtractorMode;
  /** Delivery charge (rupees) for this customer; the call can still dispute it. */
  deliveryCharge?: number;
}): Promise<Session> {
  const buyerType: BuyerType = input.buyerType === "wholesaler" ? "wholesaler" : "household";
  const session: Session = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    buyerName: input.buyerName?.trim() || (buyerType === "wholesaler" ? "Kirana buyer" : "Household buyer"),
    buyerPhone: input.buyerPhone?.trim() || "",
    mode: input.mode === "rules" ? "rules" : "auto",
    state: createConversation(buyerType, { deliveryCharge: input.deliveryCharge }),
  };
  await save(deps().kv, session);
  return session;
}

export function getSession(id: string): Promise<Session | undefined> {
  return load(deps().kv, id);
}

export type UtteranceResult = { ok: true; line: TranscriptLine; session: Session } | { ok: false; status: 404 | 409; error: string };

/** Add one line of the call. visitor (a hashed client address) keys the per-visitor LLM limit. */
export async function addUtterance(id: string, utt: Utterance, visitor?: string): Promise<UtteranceResult> {
  const r = await withSession(id, async (session, d): Promise<UtteranceResult> => {
    if (session.result) return { ok: false, status: 409, error: "order already confirmed" };
    if (session.state.transcript.length >= MAX_LINES) return { ok: false, status: 409, error: `call too long (${MAX_LINES} lines): start a new call` };
    const { extractor, warning } = await extractorFor(session, visitor, d);
    const out = await processUtterance(session.state, utt, { catalogue, extractor, fallback: rulesExtractor });
    session.state = out.state;
    if (warning && !session.state.warnings.includes(warning)) session.state.warnings.push(warning);
    await save(d.kv, session);
    return { ok: true, line: out.line, session };
  });
  return r ?? { ok: false, status: 404, error: "no such session" };
}

/** Shopkeeper pressed "Read back": same as the seller saying "toh final". */
export function startReadback(id: string, visitor?: string): Promise<UtteranceResult> {
  return addUtterance(id, { speaker: "seller", text: "Toh final" }, visitor);
}

export async function confirmSession(
  id: string,
  force = false,
): Promise<{ session: Session; issues: ConfirmIssue[]; result?: ConfirmResult } | undefined> {
  // Runs after every line already said has been processed (same per-session queue and lock).
  return withSession(id, async (session, d) => {
    if (session.result) return { session, issues: [], result: session.result };
    const issues = confirmIssues(session.state, catalogue);
    const blocking = force ? issues.filter((i) => i.problem === "nothing confirmed yet") : issues;
    if (blocking.length) return { session, issues: blocking };
    const createdAt = new Date(d.now()).toISOString();
    const day = createdAt.slice(0, 10);
    const seq = await d.kv.incr(`pakka:billseq:${day}`, 2 * 86_400);
    const billId = `PK-${day.replace(/-/g, "")}-${String(seq).padStart(3, "0")}`;
    const bill = buildBill(session.state, catalogue, { id: billId, buyerName: session.buyerName, buyerPhone: session.buyerPhone, createdAt });
    const result: ConfirmResult = {
      bill,
      packingSlip: buildPackingSlip(bill, catalogue),
      whatsapp: { text: whatsappText(bill), url: whatsappLink(bill) },
    };
    session.result = result;
    await save(d.kv, session);
    const events = insightsFromCall(session.state, catalogue, createdAt);
    if (events.length) await d.kv.rpush(`pakka:insights:${day}`, JSON.stringify(events), INSIGHTS_TTL_SEC);
    return { session, issues, result };
  });
}

export async function dailyInsights(date = today()) {
  const stored = (await deps().kv.lrange(`pakka:insights:${date}`)).flatMap((raw) => JSON.parse(raw) as InsightEvent[]);
  return summarize([...(date === today() ? seedInsights() : []), ...stored], catalogue, date);
}

/** JSON-safe view of a session for the API. */
export function sessionView(session: Session) {
  return {
    id: session.id,
    createdAt: session.createdAt,
    buyerName: session.buyerName,
    buyerPhone: session.buyerPhone,
    mode: session.mode,
    shopName: catalogue.shopName[session.state.buyerType],
    state: session.state,
    issues: confirmIssues(session.state, catalogue),
    result: session.result ?? null,
  };
}
