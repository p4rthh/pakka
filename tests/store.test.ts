import { afterEach, describe, expect, it } from "vitest";
import { resetLlmCooldowns } from "../src/engine";
import { memoryKv, upstashKv } from "../src/server/kv";
import { addUtterance, confirmSession, createSession, dailyInsights, getSession, llmStatus, setStoreDepsForTests, startReadback } from "../src/server/store";
import { fakeUpstash } from "./fake-redis";

afterEach(() => {
  setStoreDepsForTests(null);
  resetLlmCooldowns();
});

/** A Gemini stub that answers every line with one confirm of Kolam 5 kg. */
function geminiStub() {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    const text = '{"actions":[{"type":"confirm","ref":{"label":"Kolam","skuIds":["rice-kolam"]},"qty":{"value":5,"unit":"kg"}}]}';
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls: () => calls };
}

describe("session store", () => {
  it("a call survives a new serverless instance when sessions live in Redis", async () => {
    const redis = fakeUpstash();
    // Instance 1 starts the call and hears a line.
    setStoreDepsForTests({ env: {}, kv: upstashKv("https://r", "tok", redis.fetchImpl) });
    const s = await createSession({ buyerType: "household", mode: "rules" });
    expect((await addUtterance(s.id, { speaker: "buyer", text: "Kolam 5 kilo de do" })).ok).toBe(true);
    // Instance 2 (fresh Kv client, nothing in its memory) continues and confirms it.
    setStoreDepsForTests({ env: {}, kv: upstashKv("https://r", "tok", redis.fetchImpl) });
    expect((await getSession(s.id))?.state.candidates[0]).toMatchObject({ skuId: "rice-kolam", state: "confirmed" });
    await addUtterance(s.id, { speaker: "buyer", text: "Tata namak 1 packet" });
    expect((await startReadback(s.id)).ok).toBe(true);
    const r = await confirmSession(s.id);
    expect(r?.result?.bill.total).toBe(5 * 62 + 28);
    expect(r?.result?.bill.id).toMatch(/^PK-\d{8}-001$/);
    expect((await dailyInsights()).lostSalesValue).toBeGreaterThan(0); // seeded rows still show
    expect(await addUtterance(s.id, { speaker: "buyer", text: "aur ek" })).toEqual({ ok: false, status: 409, error: "order already confirmed" });
  });

  it("unknown or malformed ids are 404, not a Redis lookup of an arbitrary key", async () => {
    const redis = fakeUpstash();
    setStoreDepsForTests({ env: {}, kv: upstashKv("https://r", "tok", redis.fetchImpl) });
    expect(await getSession("../../etc")).toBeUndefined();
    expect(redis.requests).toHaveLength(0);
    expect(await addUtterance("00000000-0000-0000-0000-000000000000", { speaker: "buyer", text: "x" })).toMatchObject({ ok: false, status: 404 });
    expect(await confirmSession("00000000-0000-0000-0000-000000000000")).toBeUndefined();
  });

  it("waits for another instance's lock on the session, then applies the line", async () => {
    const kv = memoryKv();
    setStoreDepsForTests({ env: {}, kv });
    const s = await createSession({ mode: "rules" });
    await kv.setNx(`pakka:lock:${s.id}`, "other-instance", 10_000);
    const pending = addUtterance(s.id, { speaker: "buyer", text: "Kolam 5 kilo de do" });
    await new Promise((r) => setTimeout(r, 250));
    expect((await getSession(s.id))?.state.transcript).toHaveLength(0);
    await kv.delIf(`pakka:lock:${s.id}`, "other-instance");
    expect((await pending).ok).toBe(true);
    expect((await getSession(s.id))?.state.transcript).toHaveLength(1);
  });

  it("lines said at once are applied in order", async () => {
    setStoreDepsForTests({ env: {}, kv: memoryKv() });
    const s = await createSession({ mode: "rules" });
    await Promise.all(["Kolam 5 kilo de do", "Tata namak 1 packet", "Kolam 5 nahi, 10 kilo kar do"].map((text) => addUtterance(s.id, { speaker: "buyer", text })));
    const state = (await getSession(s.id))!.state;
    expect(state.transcript.map((l) => l.text)).toEqual(["Kolam 5 kilo de do", "Tata namak 1 packet", "Kolam 5 nahi, 10 kilo kar do"]);
    expect(state.candidates.find((c) => c.skuId === "rice-kolam")?.qty).toEqual({ value: 10, unit: "kg" });
  });
});

describe("LLM use from the store", () => {
  it("demo-script sessions (mode rules) never call a model even with keys set", async () => {
    const g = geminiStub();
    setStoreDepsForTests({ env: { GEMINI_API_KEY: "g" }, kv: memoryKv(), fetchImpl: g.fetchImpl });
    const s = await createSession({ mode: "rules" });
    const r = await addUtterance(s.id, { speaker: "buyer", text: "Kolam 5 kilo de do" }, "visitor");
    expect(r.ok && r.line.extractor).toBe("rules");
    expect(g.calls()).toBe(0);
  });

  it("over the per-visitor limit, lines degrade to the rules with one warning instead of erroring", async () => {
    const g = geminiStub();
    setStoreDepsForTests({ env: { GEMINI_API_KEY: "g", PAKKA_LLM_RATE_PER_MIN: "1" }, kv: memoryKv(), fetchImpl: g.fetchImpl });
    const s = await createSession({ mode: "auto" });
    const first = await addUtterance(s.id, { speaker: "buyer", text: "Kolam 5 kilo de do" }, "v1");
    const second = await addUtterance(s.id, { speaker: "buyer", text: "Tata namak 1 packet" }, "v1");
    const third = await addUtterance(s.id, { speaker: "buyer", text: "Parle G 2 packet" }, "v1");
    expect([first, second, third].map((r) => r.ok && r.line.extractor)).toEqual(["gemini:gemini-3.5-flash-lite", "rules", "rules"]);
    expect(g.calls()).toBe(1);
    const warnings = (await getSession(s.id))!.state.warnings;
    expect(warnings.filter((w) => /LLM limit reached \(1 lines a minute\)/.test(w))).toHaveLength(1);
    // Another visitor still gets the model.
    const other = await createSession({ mode: "auto" });
    expect(await addUtterance(other.id, { speaker: "buyer", text: "Kolam 5 kilo de do" }, "v2")).toMatchObject({ ok: true, line: { extractor: "gemini:gemini-3.5-flash-lite" } });
  });

  it("status exposes the chain, rate limit and storage", () => {
    setStoreDepsForTests({ env: { GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" }, kv: memoryKv() });
    expect(llmStatus()).toMatchObject({
      provider: "gemini",
      chain: [{ provider: "gemini" }, { provider: "anthropic" }],
      rateLimit: { perMinute: 20, perDay: 40, globalPerDay: 200 },
    });
  });
});
