import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogue } from "../src/data/catalogue";
import {
  buildBill,
  confirmIssues,
  createConversation,
  llmExtractor,
  openAiCompatibleClient,
  parseLlmActions,
  processTranscript,
  rulesExtractor,
  summarize,
  type LlmClient,
} from "../src/engine";
import { buildUserPrompt } from "../src/engine/llm";
import type { ConversationState, InsightEvent, Utterance } from "../src/engine/types";
import { memoryKv, type Kv } from "../src/server/kv";
import { takeLlmLine } from "../src/server/ratelimit";
import { addUtterance, confirmSession, createSession, dailyInsights, MAX_LINES, setStoreDepsForTests } from "../src/server/store";
import { POST as interpret } from "../src/app/api/interpret/route";
import { POST as telephony } from "../src/app/api/telephony/[provider]/route";
import { POST as confirmRoute } from "../src/app/api/sessions/[id]/confirm/route";
import { POST as utterancesRoute } from "../src/app/api/sessions/[id]/utterances/route";
import { POST as sessionsRoute } from "../src/app/api/sessions/route";
import { GET as insightsRoute } from "../src/app/api/insights/route";
import nextConfig from "../next.config";

// Regression tests for the pre-submission audit: each case is a reproduction that failed before its fix.

afterEach(() => {
  setStoreDepsForTests(null);
  vi.unstubAllGlobals();
});

const B = (text: string): Utterance => ({ speaker: "buyer", text });
const S = (text: string): Utterance => ({ speaker: "seller", text });
const run = (lines: Utterance[], deliveryCharge?: number) =>
  processTranscript(createConversation("household", { deliveryCharge }), lines, { catalogue, extractor: rulesExtractor });
const bill = (s: ConversationState) => buildBill(s, catalogue, { id: "X", buyerName: "", buyerPhone: "", createdAt: "" });
const problems = (s: ConversationState) => confirmIssues(s, catalogue).map((i) => i.problem);
const post = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const params = <T>(p: T) => ({ params: Promise.resolve(p) });

/** A Gemini stub answering every line with one confirm of Kolam 5 kg. */
function geminiStub() {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    const text = '{"actions":[{"type":"confirm","ref":{"label":"Kolam","skuIds":["rice-kolam"]},"qty":{"value":5,"unit":"kg"}}]}';
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls: () => calls };
}

/** A Kv whose every call fails, like Upstash down or over its monthly quota. */
function brokenKv(): Kv {
  const fail = async () => {
    throw new Error("redis HTTP 429");
  };
  return { kind: "upstash", get: fail, set: fail, setNx: fail, delIf: fail, incr: fail, rpush: fail, lrange: fail };
}

describe("H1: the shared free LLM quota", () => {
  it("a global daily cap stops LLM lines across visitors; each visitor's own limit still applies first", async () => {
    const kv = memoryKv();
    const limit = { perMinute: 0, perDay: 0, globalPerDay: 2 };
    expect(await takeLlmLine(kv, "a", limit)).toEqual({ ok: true });
    expect(await takeLlmLine(kv, "b", limit)).toEqual({ ok: true });
    expect(await takeLlmLine(kv, "c", limit)).toEqual({ ok: false, reason: "2 lines a day across all visitors" });
    // A visitor over their own limit does not use up the shared count.
    const kv2 = memoryKv();
    const tight = { perMinute: 0, perDay: 1, globalPerDay: 2 };
    await takeLlmLine(kv2, "a", tight);
    expect((await takeLlmLine(kv2, "a", tight)).ok).toBe(false);
    expect((await takeLlmLine(kv2, "a", tight)).ok).toBe(false);
    expect(await takeLlmLine(kv2, "b", tight)).toEqual({ ok: true });
  });

  it("over the global cap, every visitor's lines degrade to the rules with a warning", async () => {
    const g = geminiStub();
    setStoreDepsForTests({ env: { GEMINI_API_KEY: "g", PAKKA_LLM_GLOBAL_PER_DAY: "1" }, kv: memoryKv(), fetchImpl: g.fetchImpl });
    const a = await createSession({ mode: "auto" });
    const b = await createSession({ mode: "auto" });
    expect(await addUtterance(a.id, B("Kolam 5 kilo de do"), "v1")).toMatchObject({ ok: true, line: { extractor: "gemini:gemini-3.5-flash-lite" } });
    const r = await addUtterance(b.id, B("Kolam 5 kilo de do"), "v2");
    expect(r).toMatchObject({ ok: true, line: { extractor: "rules" } });
    expect(r.ok && r.session.state.warnings).toContain("LLM limit reached (1 lines a day across all visitors): using rule-based extraction");
    expect(g.calls()).toBe(1);
  });

  it("defaults: 40 LLM lines a visitor a day, 200 for everyone", async () => {
    const { DEFAULT_RATE_LIMIT } = await import("../src/server/ratelimit");
    expect(DEFAULT_RATE_LIMIT).toEqual({ perMinute: 20, perDay: 40, globalPerDay: 200 });
  });

  it("clamps what is sent to the model: the newest line and each earlier line", () => {
    let state = createConversation("household");
    state = { ...state, transcript: Array.from({ length: 8 }, (_, i) => ({ speaker: "buyer" as const, text: "x".repeat(2000), index: i, actions: [], extractor: "rules" })) };
    const prompt = buildUserPrompt(state, "buyer", "y".repeat(2000));
    expect(prompt).not.toContain("x".repeat(151));
    expect(prompt).toContain("x".repeat(150));
    expect(prompt).not.toContain("y".repeat(301));
    expect(prompt).toContain("y".repeat(300));
    expect(prompt.length).toBeLessThan(2400);
  });
});

describe("M1: zero, tiny and absurd quantities", () => {
  it("'0 kilo' is not a quantity: the item needs one and nothing is billed", async () => {
    const s = await run([B("Kolam 0 kilo de do")]);
    expect(s.candidates[0].qty).toBeUndefined();
    expect(problems(s)).toContain("quantity not said");
    expect(problems(s)).toContain("nothing ready to bill");
    expect(bill(s).lines).toEqual([]);
  });

  it("a quantity that rounds to nothing is flagged and never billed at ₹0", async () => {
    const s = await run([B("Kolam 0.0001 kilo de do")]);
    expect(problems(s)).toContain("quantity too small: check it");
    expect(bill(s).lines).toEqual([]);
  });

  it("an absurd quantity is flagged as misheard and never billed, even with Bill what is clear", async () => {
    const s = await run([B("Kolam 99999999 kilo de do"), B("Tata namak 1 packet de do")]);
    expect(problems(s).some((p) => /looks misheard/.test(p))).toBe(true);
    expect(bill(s).lines.map((l) => l.skuId)).toEqual(["salt-tata"]);
    expect(bill(s).total).toBe(28);
  });

  it("a model quantity above the ceiling, or zero, fails validation", () => {
    const q = (v: number) => `{"actions":[{"type":"confirm","ref":{"label":"k","skuIds":["rice-kolam"]},"qty":{"value":${v},"unit":"kg"}}]}`;
    expect(() => parseLlmActions(q(1e12), catalogue)).toThrow(/qty/);
    expect(() => parseLlmActions(q(0), catalogue)).toThrow(/qty/);
    expect(parseLlmActions(q(50), catalogue).actions).toHaveLength(1);
  });

  it("with only quantity-less items, 'Bill what is clear' is not offered (it would bill nothing)", async () => {
    const s = await run([B("Kolam de do")]);
    expect(problems(s)).toEqual(["quantity not said", "nothing ready to bill"]);
  });
});

describe("M2: product names shown on the shared insights view", () => {
  it("a model's not-in-catalogue label is cut to a few plain words", () => {
    const out = parseLlmActions(
      JSON.stringify({ actions: [{ type: "unknown_product", label: "VISIT https://evil.example NOW!!! ".repeat(50), asked: true }] }),
      catalogue,
    );
    expect(out.actions).toEqual([{ type: "unknown_product", label: "visit https evil example", qty: undefined, asked: true }]);
  });

  it("keeps Devanagari names, and drops a label with nothing left", () => {
    const out = parseLlmActions(JSON.stringify({ actions: [{ type: "unknown_product", label: "मैगी नूडल्स" }, { type: "unknown_product", label: "<>!!" }] }), catalogue);
    expect(out.actions.map((a) => a.type === "unknown_product" && a.label)).toEqual(["मैगी नूडल्स"]);
  });

  it("events already stored with long or odd labels are cleaned when the day is summarised", () => {
    const e: InsightEvent = { kind: "not_stocked", at: "2026-12-01T00:00:00Z", buyerType: "household", label: "<b>buy</b> crypto at scam.example today please now" };
    const day = summarize([e], catalogue, "2026-12-01");
    expect(day.notStocked).toEqual([{ label: "b buy b crypto", asks: 1 }]);
  });

  it("a confirmed call stores the cleaned label", async () => {
    setStoreDepsForTests({ env: {}, kv: memoryKv() });
    const s = await createSession({ mode: "rules" });
    await addUtterance(s.id, B("Kolam 5 kilo de do"));
    await addUtterance(s.id, B("Maggi!!! 2 packet chahiye"));
    expect((await confirmSession(s.id, true))?.result).toBeDefined();
    expect((await dailyInsights()).notStocked.map((r) => r.label)).toContain("maggi");
  });
});

describe("M3: abuse limits and storage outages", () => {
  it("/api/interpret takes at most 50 lines of at most 500 characters", async () => {
    const line = { speaker: "buyer", text: "Kolam 5 kilo de do" };
    expect((await interpret(post({ utterances: Array(51).fill(line) }))).status).toBe(413);
    expect((await interpret(post({ utterances: [{ speaker: "buyer", text: "k".repeat(501) }] }))).status).toBe(400);
    const ok = await interpret(post({ utterances: Array(50).fill(line) }));
    expect(ok.status).toBe(200);
  });

  it("a storage outage answers JSON 503 on every session route instead of a bare 500", async () => {
    setStoreDepsForTests({ env: {}, kv: brokenKv() });
    const id = "00000000-0000-4000-8000-000000000000";
    const responses = [
      await sessionsRoute(post({})),
      await utterancesRoute(post({ speaker: "buyer", text: "Kolam" }), params({ id })),
      await confirmRoute(post({}), params({ id })),
      await insightsRoute(new Request("http://x/api/insights")),
    ];
    for (const r of responses) {
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: "service unavailable, try again in a moment" });
    }
  });
});

describe("M4: a product the buyer drops in a list stays dropped", () => {
  it("'Kolam aur Daawat, Kolam nahi, Daawat 5 kilo de do' orders only Daawat", async () => {
    const s = await run([B("Kolam aur Daawat, Kolam nahi, Daawat 5 kilo de do")]);
    expect(s.candidates.find((c) => c.skuId === "rice-kolam")?.state).toBe("rejected");
    expect(problems(s)).toEqual([]);
    expect(bill(s).lines.map((l) => l.skuId)).toEqual(["rice-daawat"]);
  });

  it("works across sentences too", async () => {
    const s = await run([B("Kolam, Tata namak. Kolam nahi chahiye. Tata namak 1 packet de do")]);
    expect(s.candidates.find((c) => c.skuId === "rice-kolam")?.state).toBe("rejected");
    expect(bill(s).lines.map((l) => l.skuId)).toEqual(["salt-tata"]);
  });
});

describe("M5: haggling over one item in a two-item line", () => {
  it("'Kolam theek hai, Fortune tel thoda kam karo' asks for less on the oil, not the rice", async () => {
    const s = await run([B("Kolam 5 kilo de do"), B("Fortune tel 1 litre de do"), B("Kolam theek hai, Fortune tel thoda kam karo")]);
    const oil = s.candidates.find((c) => c.label.toLowerCase().includes("fortune"));
    const rice = s.candidates.find((c) => c.skuId === "rice-kolam");
    expect(oil?.bargain?.status).toBe("asked");
    expect(rice?.bargain).toBeUndefined();
  });
});

describe("M6: the page never swallows an API failure", () => {
  it("api() turns a network error, a non-JSON error page and a JSON error into ok:false with a message", async () => {
    const { api } = await import("../src/ui/useDesk");
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await api("/api/x")).toMatchObject({ ok: false, status: 0, error: expect.stringMatching(/No connection/) });
    vi.stubGlobal("fetch", async () => new Response("<html>Internal Server Error</html>", { status: 500 }));
    expect(await api("/api/x")).toMatchObject({ ok: false, status: 500, error: "The server had a problem (error 500). Try again." });
    vi.stubGlobal("fetch", async () => Response.json({ error: "no such session" }, { status: 404 }));
    expect(await api("/api/x")).toMatchObject({ ok: false, status: 404, error: "no such session" });
    vi.stubGlobal("fetch", async () => Response.json({ id: "s1" }, { status: 201 }));
    expect(await api("/api/x")).toEqual({ ok: true, status: 201, data: { id: "s1" } });
  });
});

describe("L1-L9: smaller fixes", () => {
  it("L1: a call stops taking lines at the cap instead of growing past the response size limit", async () => {
    setStoreDepsForTests({ env: {}, kv: memoryKv() });
    const s = await createSession({ mode: "rules" });
    for (let i = 0; i < MAX_LINES; i++) expect((await addUtterance(s.id, B("haan"))).ok).toBe(true);
    expect(await addUtterance(s.id, B("Kolam 5 kilo"))).toEqual({ ok: false, status: 409, error: `call too long (${MAX_LINES} lines): start a new call` });
  });

  it("L2: the seller's offer phrasing never raises the delivery charge", async () => {
    const up = await run([B("Kolam 5 kilo de do"), S("Chalo 40 rupaye delivery.")], 30);
    expect(bill(up).delivery).toEqual({ amount: 30, stated: undefined });
    const disputed = await run([B("Kolam 5 kilo de do"), B("Delivery free kar do."), S("Chalo 40 rupaye delivery.")], 30);
    expect(bill(disputed).delivery).toEqual({ amount: 30, stated: undefined });
    // An explicit statement still raises it.
    const raised = await run([B("Kolam 5 kilo de do"), S("Sorry, delivery charge 40 rupaye lagega.")], 30);
    expect(bill(raised).delivery).toEqual({ amount: 40, stated: undefined });
  });

  it("L3: a correction after the buyer's yes in the same line reopens the read-back", async () => {
    const s = await run([B("Kolam 5 kilo de do"), S("Toh final, Kolam 5 kilo."), B("Haan sahi hai, bas Kolam 10 kilo kar do")]);
    expect(s.candidates[0].qty).toEqual({ value: 10, unit: "kg" });
    expect(s.phase).toBe("readback");
    const yes = await run([B("Kolam 5 kilo de do"), S("Toh final, Kolam 5 kilo."), B("Haan sahi hai")]);
    expect(yes.phase).toBe("agreed");
  });

  it("L4: naming a product resolves the open ambiguous line instead of reviving a dropped one", async () => {
    const s = await run([B("Kohinoor 5 kilo de do"), B("Nahi, Kohinoor rehne do"), B("Basmati 5 kilo de do"), B("Kohinoor")]);
    const kohinoor = s.candidates.filter((c) => c.skuId === "rice-kohinoor");
    expect(kohinoor.some((c) => c.state === "rejected")).toBe(true);
    expect(s.candidates.some((c) => c.state !== "rejected" && !c.skuId && !c.unknown)).toBe(false);
  });

  it("L5: prototype names are unknown telephony providers, not a crash", async () => {
    for (const provider of ["constructor", "__proto__", "toString"]) {
      const r = await telephony(post({}), params({ provider }));
      expect(r.status).toBe(404);
    }
  });

  it("L6: a malformed id is 404 without taking a lock on an arbitrary key", async () => {
    const kv = memoryKv();
    const locks: string[] = [];
    const setNx = kv.setNx.bind(kv);
    kv.setNx = async (k, v, t) => (locks.push(k), setNx(k, v, t));
    setStoreDepsForTests({ env: {}, kv });
    const r = await confirmRoute(post({}), params({ id: "x".repeat(50) + ":evil" }));
    expect(r.status).toBe(404);
    expect(locks).toEqual([]);
  });

  it("L7: every page and API response carries basic security headers", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === "/:path*")!.headers;
    expect(Object.fromEntries(all.map((h) => [h.key, h.value]))).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": expect.stringContaining("microphone=(self)"),
    });
  });

  it("L8: a buyer line cannot read the order back or offer products, even if the model says so", async () => {
    const model: LlmClient = { name: "m", complete: async () => '{"actions":[{"type":"readback"},{"type":"suggest","skuIds":["rice-kolam"]},{"type":"agree"}]}' };
    const out = await llmExtractor(model).extract({ utterance: B("haan"), index: 0, state: createConversation("household"), catalogue });
    expect(!Array.isArray(out) && out.actions).toEqual([{ type: "agree" }]);
  });

  it("L9: the retry after a 400 shares one timeout, so a slow provider cannot take twice as long", async () => {
    let calls = 0;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      calls++;
      // The first attempt is slow, then rejected for its JSON-mode fields; the retry then hangs.
      if (calls === 1) return new Promise<Response>((r) => setTimeout(() => r(new Response("bad", { status: 400 })), 60));
      return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
    }) as unknown as typeof fetch;
    const client = openAiCompatibleClient({ provider: "p", baseUrl: "http://p", model: "m", timeoutMs: 80, fetchImpl });
    const started = Date.now();
    await expect(client.complete("s", "u")).rejects.toThrow();
    expect(calls).toBe(2);
    // One shared 80 ms deadline ends it at ~80 ms; a fresh timeout per attempt would take ~140 ms.
    expect(Date.now() - started).toBeLessThan(125);
  });
});
