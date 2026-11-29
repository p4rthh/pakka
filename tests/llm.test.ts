import { describe, expect, it } from "vitest";
import { catalogue } from "../src/data/catalogue";
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  systemPromptFor,
} from "../src/engine/llm";
import {
  anthropicClient,
  buildBill,
  createConversation,
  geminiClient,
  llmExtractor,
  parseLlmActions,
  processUtterance,
  resolveLlmConfig,
  type ConversationState,
  type LlmClient,
  type Speaker,
} from "../src/engine";

const fake = (reply: string | Error): LlmClient => ({
  name: "fake",
  async complete() {
    if (reply instanceof Error) throw reply;
    return reply;
  },
});

describe("resolveLlmConfig", () => {
  it("reports 'key not set' with no keys", () => {
    const cfg = resolveLlmConfig({});
    expect(cfg.provider).toBeNull();
    expect(cfg.message).toMatch(/key not set/);
  });
  it("tries free Gemini before paid Anthropic, honours model overrides", () => {
    expect(resolveLlmConfig({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" })).toMatchObject({
      provider: "gemini",
      chain: [{ provider: "gemini" }, { provider: "anthropic", model: "claude-haiku-5-5" }],
    });
    expect(resolveLlmConfig({ GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini-x" })).toMatchObject({ provider: "gemini", model: "gemini-x" });
  });
  it("a forced provider without its key says which key is missing", () => {
    expect(resolveLlmConfig({ PAKKA_LLM_PROVIDER: "gemini", ANTHROPIC_API_KEY: "a" }).message).toMatch(/GEMINI_API_KEY key not set/);
    expect(resolveLlmConfig({ PAKKA_LLM_PROVIDER: "rules", ANTHROPIC_API_KEY: "a" }).provider).toBeNull();
  });
  it("treats blank keys and .env.example placeholders as unset", () => {
    expect(resolveLlmConfig({ ANTHROPIC_API_KEY: "  " }).provider).toBeNull();
    expect(resolveLlmConfig({ ANTHROPIC_API_KEY: "your-anthropic-api-key" }).provider).toBeNull();
  });
});

describe("parseLlmActions", () => {
  it("keeps valid actions, drops refs with unknown SKU ids and junk", () => {
    const raw = `Sure! {"actions":[
      {"type":"confirm","ref":{"label":"kolam","skuIds":["rice-kolam","made-up"]},"qty":{"value":"5","unit":"kg"}},
      {"type":"reject","ref":{"label":"x","skuIds":["nope"]},"reason":"price"},
      {"type":"teleport"},
      {"type":"set_qty","ref":{"label":"lux","skuIds":["soap-lux"]}},
      {"type":"agree"}
    ]}`;
    // A ref naming an invented SKU next to a real one is dropped whole: keeping only the real id would
    // turn the model's guess into a confident single product.
    expect(parseLlmActions(raw, catalogue)).toEqual({ actions: [{ type: "agree" }], dropped: 4 });
    const clean = raw.replace(',"made-up"', "");
    expect(parseLlmActions(clean, catalogue).actions[0]).toEqual({
      type: "confirm",
      ref: { label: "kolam", skuIds: ["rice-kolam"], categoryOnly: undefined, category: "rice" },
      qty: { value: 5, unit: "kg" },
    });
  });
  it("throws on an unsupported unit; an empty list is a valid no-op", () => {
    expect(() => parseLlmActions(`{"actions":[{"type":"confirm","ref":{"label":"x","skuIds":["rice-kolam"]},"qty":{"value":2,"unit":"tonne"}}]}`, catalogue)).toThrow(/unit/);
    expect(() => parseLlmActions(`{"actions":[{"type":"set_qty","ref":{"label":"lux","skuIds":["soap-lux"]},"qty":{"value":-1}}]}`, catalogue)).toThrow(/qty/);
    expect(parseLlmActions(`{"actions":[]}`, catalogue)).toEqual({ actions: [], dropped: 0 });
  });
  it("throws when there is no JSON", () => {
    expect(() => parseLlmActions("I could not understand", catalogue)).toThrow();
  });
});

describe("llmExtractor", () => {
  it("drives the engine with model output", async () => {
    const ex = llmExtractor(fake(`{"actions":[{"type":"confirm","ref":{"label":"Fortune","skuIds":["oil-fortune-sunflower"]},"qty":{"value":2,"unit":"litre"}}]}`));
    const r = await processUtterance(createConversation("household"), { speaker: "buyer", text: "Fortune do litre" }, { catalogue, extractor: ex });
    expect(r.line.extractor).toBe("fake");
    expect(r.state.candidates[0]).toMatchObject({ skuId: "oil-fortune-sunflower", state: "confirmed", qty: { value: 2, unit: "litre" } });
  });

  it("never lets a seller line confirm items", async () => {
    const ex = llmExtractor(fake(`{"actions":[{"type":"confirm","ref":{"label":"Lux","skuIds":["soap-lux"]},"qty":{"value":2}},{"type":"readback"}]}`));
    const r = await processUtterance(createConversation("household"), { speaker: "seller", text: "Toh final: Lux 2" }, { catalogue, extractor: ex });
    expect(r.state.candidates).toHaveLength(0);
    expect(r.state.phase).toBe("readback");
  });

  it("falls back to rules for the whole line when any model action is invalid", async () => {
    const ex = llmExtractor(fake(`{"actions":[{"type":"reject","ref":{"label":"x","skuIds":["nope"]},"reason":"price"},{"type":"confirm","ref":{"label":"Kolam","skuIds":["rice-kolam"]}}]}`));
    const r = await processUtterance(createConversation("household"), { speaker: "buyer", text: "Daawat nahi, Kolam 2 kilo de do" }, { catalogue, extractor: ex });
    expect(r.line.extractor).toBe("rules");
    expect(r.state.warnings[0]).toMatch(/failed validation/);
    expect(r.state.candidates.find((c) => c.skuId === "rice-daawat")?.state).toBe("rejected");
  });

  it("falls back to the rule-based extractor when the model call fails", async () => {
    const ex = llmExtractor(fake(new Error("HTTP 529")));
    const r = await processUtterance(createConversation("household"), { speaker: "buyer", text: "Kolam 5 kilo de do" }, { catalogue, extractor: ex });
    expect(r.line.extractor).toBe("rules");
    expect(r.state.warnings[0]).toMatch(/HTTP 529/);
    expect(r.state.candidates[0]).toMatchObject({ skuId: "rice-kolam", state: "confirmed" });
  });
});

describe("HTTP clients", () => {
  it("anthropic client sends the Messages API shape", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchStub = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ content: [{ type: "text", text: '{"actions":[]}' }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await anthropicClient("k", "claude-haiku-5-5", fetchStub).complete("sys", "usr");
    expect(out).toBe('{"actions":[]}');
    expect(seen!.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("k");
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({ model: "claude-haiku-5-5", system: "sys" });
  });

  it("gemini client surfaces HTTP errors", async () => {
    const fetchStub = (async () => new Response("quota", { status: 429 })) as unknown as typeof fetch;
    await expect(geminiClient("k", "gemini-3.5-flash-lite", fetchStub).complete("s", "u")).rejects.toThrow(/429/);
  });
});

describe("mol-bhav through the LLM extractor", () => {
  const KOLAM = `{"label":"kolam","skuIds":["rice-kolam"]}`;

  it("validates price actions: string prices accepted, ref optional, bad price or bad ref dropped", () => {
    const raw = `{"actions":[
      {"type":"price_ask","ref":${KOLAM},"price":"58"},
      {"type":"price_offer","price":60},
      {"type":"price_accept"},
      {"type":"price_refuse","ref":${KOLAM}},
      {"type":"price_offer","price":-5},
      {"type":"price_accept","ref":{"label":"x","skuIds":["nope"]}},
      {"type":"price_ask","price":"cheap"}
    ]}`;
    const { actions, dropped } = parseLlmActions(raw, catalogue);
    expect(dropped).toBe(3);
    expect(actions.map((a) => [a.type, "price" in a ? a.price : undefined, "ref" in a ? a.ref?.skuIds[0] : undefined])).toEqual([
      ["price_ask", 58, "rice-kolam"],
      ["price_offer", 60, undefined],
      ["price_accept", undefined, undefined],
      ["price_refuse", undefined, "rice-kolam"],
    ]);
  });

  it("the prompt teaches the vocabulary and the order brief shows list rates and open offers", () => {
    expect(SYSTEM_PROMPT).toMatch(/price_ask[\s\S]*price_offer[\s\S]*price_refuse[\s\S]*price_accept/);
    const state = createConversation("household");
    state.candidates.push({ id: "c1", skuId: "rice-kolam", label: "Kolam", state: "confirmed", qty: { value: 5, unit: "kg" }, needs: [], history: [], bargain: { status: "offered", offered: 58, offeredAt: 1, at: 1 } });
    const prompt = buildUserPrompt(state, "buyer", "theek hai");
    expect(prompt).toContain("seller offered 58, waiting for buyer");
    // The catalogue is in the fixed system prefix (cacheable), not repeated in every line's prompt.
    expect(prompt).not.toContain("CATALOGUE");
    expect(systemPromptFor(catalogue)).toMatch(/rice-kolam \|.*₹62 retail \/ ₹56 wholesale per kg/);
    expect(systemPromptFor(catalogue).startsWith(SYSTEM_PROMPT)).toBe(true);
  });

  async function say(model: Array<[Speaker, string, string]>): Promise<ConversationState> {
    let state = createConversation("household");
    for (const [speaker, text, reply] of model) state = (await processUtterance(state, { speaker, text }, { catalogue, extractor: llmExtractor(fake(reply)) })).state;
    return state;
  }

  it("offer + accept from the model changes the billed rate; the reducer still guards it", async () => {
    const s = await say([
      ["buyer", "Kolam 5 kilo de do", `{"actions":[{"type":"confirm","ref":${KOLAM},"qty":{"value":5,"unit":"kg"}}]}`],
      ["buyer", "58 mein do na", `{"actions":[{"type":"price_ask","ref":${KOLAM},"price":58}]}`],
      ["seller", "chalo 59 laga deta hoon", `{"actions":[{"type":"price_offer","price":59}]}`],
      ["buyer", "theek hai", `{"actions":[{"type":"price_accept"}]}`],
    ]);
    expect(s.candidates[0]).toMatchObject({ agreedRate: 59, listRate: 62 });
    expect(buildBill(s, catalogue, { id: "X", buyerName: "", buyerPhone: "", createdAt: "" }).total).toBe(295);
  });

  it("a model price_accept with no seller offer, or a buyer line claiming an offer, changes nothing", async () => {
    const s = await say([
      ["buyer", "Kolam 5 kilo de do", `{"actions":[{"type":"confirm","ref":${KOLAM},"qty":{"value":5,"unit":"kg"}}]}`],
      ["buyer", "58 mein do, theek hai", `{"actions":[{"type":"price_offer","ref":${KOLAM},"price":58},{"type":"price_accept","price":58}]}`],
    ]);
    expect(s.candidates[0].agreedRate).toBeUndefined();
    expect(s.transcript[1].actions.map((a) => a.type)).toEqual(["price_accept"]);
  });

  it("a seller line cannot accept a price on the buyer's behalf, and an implausible offer is ignored with a warning", async () => {
    const s = await say([
      ["buyer", "Kolam 5 kilo de do", `{"actions":[{"type":"confirm","ref":${KOLAM},"qty":{"value":5,"unit":"kg"}}]}`],
      ["seller", "chalo 20 laga deta hoon", `{"actions":[{"type":"price_offer","ref":${KOLAM},"price":20},{"type":"price_accept","price":20}]}`],
    ]);
    expect(s.transcript[1].actions.map((a) => a.type)).toEqual(["price_offer"]);
    expect(s.candidates[0].bargain).toBeUndefined();
    expect(s.warnings.some((w) => /likely misheard/.test(w))).toBe(true);
  });
});
