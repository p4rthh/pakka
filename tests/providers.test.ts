import { describe, expect, it } from "vitest";
import { catalogue } from "../src/data/catalogue";
import {
  LlmHttpError,
  clientFor,
  clientsFromConfig,
  createConversation,
  geminiClient,
  llmExtractor,
  openAiCompatibleClient,
  parseLlmActions,
  processUtterance,
  resolveLlmConfig,
  stripReasoning,
  type LlmClient,
} from "../src/engine";

type Seen = { url: string; init: RequestInit; body: Record<string, unknown> };

/** A fetch stub that records requests and answers from a queue (the last answer repeats). */
function stubFetch(...answers: Array<() => Response>) {
  const seen: Seen[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    seen.push({ url, init, body: JSON.parse(init.body as string) });
    return answers[Math.min(seen.length - 1, answers.length - 1)]();
  }) as unknown as typeof fetch;
  return { impl, seen };
}

const chat = (content: unknown) => () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const status = (code: number, headers: Record<string, string> = {}) => () => new Response("err", { status: code, headers });

const KOLAM_5 = '{"actions":[{"type":"confirm","ref":{"label":"Kolam","skuIds":["rice-kolam"]},"qty":{"value":5,"unit":"kg"}}]}';

describe("openAiCompatibleClient", () => {
  it("posts a chat-completions request: bearer key, temperature 0, JSON mode, modest max_tokens", async () => {
    const { impl, seen } = stubFetch(chat('{"actions":[]}'));
    const c = openAiCompatibleClient({ provider: "x", baseUrl: "https://llm.example/v1/", apiKey: "k", model: "m", fetchImpl: impl });
    expect(c.name).toBe("x:m");
    expect(await c.complete("sys", "usr")).toBe('{"actions":[]}');
    expect(seen[0].url).toBe("https://llm.example/v1/chat/completions");
    expect((seen[0].init.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(seen[0].body).toEqual({
      model: "m",
      temperature: 0,
      max_tokens: 512,
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "usr" },
      ],
      response_format: { type: "json_object" },
    });
  });

  it("retries once without JSON mode and extras when the endpoint rejects them, and remembers", async () => {
    const { impl, seen } = stubFetch(status(400), chat("{}"));
    const c = openAiCompatibleClient({ provider: "x", baseUrl: "https://h/v1", model: "m", extraBody: { reasoning_effort: "low" }, fetchImpl: impl });
    await c.complete("s", "u");
    await c.complete("s", "u");
    expect(seen.map((s) => [s.body.response_format !== undefined, s.body.reasoning_effort !== undefined])).toEqual([
      [true, true],
      [false, false],
      [false, false],
    ]);
  });

  it("strips reasoning so a thinking model cannot break JSON parsing; array content and no key are fine", async () => {
    const { impl, seen } = stubFetch(chat('<think>{"maybe": "confirm"}</think>\n{"actions":[]}'), chat([{ type: "text", text: '{"actions":' }, { type: "text", text: "[]}" }]));
    const c = openAiCompatibleClient({ provider: "x", baseUrl: "http://localhost:11434/v1", model: "qwen3", noThink: true, fetchImpl: impl });
    expect(await c.complete("s", "u")).toBe('{"actions":[]}');
    expect(await c.complete("s", "u")).toBe('{"actions":[]}');
    expect((seen[0].init.headers as Record<string, string>).authorization).toBeUndefined();
    expect((seen[0].body.messages as Array<{ content: string }>)[1].content).toBe("u\n/no_think");
  });

  it("raises a typed HTTP error carrying Retry-After", async () => {
    const { impl } = stubFetch(status(429, { "retry-after": "30" }));
    const err = await openAiCompatibleClient({ provider: "cloudflare", baseUrl: "https://h", model: "m", fetchImpl: impl }).complete("s", "u").catch((e) => e);
    expect(err).toBeInstanceOf(LlmHttpError);
    expect(err).toMatchObject({ status: 429, retryAfter: 30, message: "cloudflare HTTP 429" });
  });
});

describe("stripReasoning", () => {
  it("keeps only the answer", () => {
    expect(stripReasoning('<think>a { b</think>{"actions":[]}')).toBe('{"actions":[]}');
    expect(stripReasoning('reasoning leaked</think> {"actions":[]}')).toBe('{"actions":[]}');
    expect(stripReasoning("<think>cut off by max_tokens {")).toBe("");
    expect(stripReasoning('{"actions":[]}')).toBe('{"actions":[]}');
  });
  it("accepts the shapes open-weight models drift into: {}, a bare list, one unwrapped action, a bare SKU id ref", () => {
    expect(parseLlmActions("{}", catalogue)).toEqual({ actions: [], dropped: 0 });
    expect(parseLlmActions('[{"type":"agree"}]', catalogue)).toEqual({ actions: [{ type: "agree" }], dropped: 0 });
    expect(parseLlmActions('{"type":"price_offer","ref":"oil-fortune-sunflower","price":155}', catalogue)).toEqual({
      actions: [{ type: "price_offer", ref: { label: "oil-fortune-sunflower", skuIds: ["oil-fortune-sunflower"], categoryOnly: undefined, category: "oil" }, price: 155 }],
      dropped: 0,
    });
    // Still strict: an unknown bare id is dropped, and an object with neither actions nor type is rejected.
    expect(parseLlmActions('{"actions":[{"type":"confirm","ref":"made-up","qty":{"value":1}}]}', catalogue).dropped).toBe(1);
    expect(() => parseLlmActions('{"action":{"type":"agree"}}', catalogue)).toThrow(/no actions array/);
  });

  it("declining an out-of-stock product as a substitute is misaimed and fails validation", () => {
    const decline = (id: string) => parseLlmActions(`{"actions":[{"type":"reject","ref":{"label":"x","skuIds":["${id}"]},"reason":"declined-substitute"}]}`, catalogue);
    expect(decline("rice-india-gate")).toMatchObject({ actions: [], dropped: 1 }); // out of stock: the product still wanted
    expect(decline("rice-daawat")).toMatchObject({ actions: [{ type: "reject", reason: "declined-substitute" }], dropped: 0 });
  });
  it("parseLlmActions ignores braces inside a think block", () => {
    expect(parseLlmActions('<think>maybe {"type":"agree"}</think>{"actions":[]}', catalogue)).toEqual({ actions: [], dropped: 0 });
  });
});

describe("provider presets", () => {
  const env = {
    CLOUDFLARE_ACCOUNT_ID: "acc123",
    CLOUDFLARE_API_TOKEN: "cf-tok",
    GEMINI_API_KEY: "g",
    GROQ_API_KEY: "gq",
    OPENROUTER_API_KEY: "or",
    LLM_BASE_URL: "http://localhost:11434/v1",
    LLM_MODEL: "llama3.3",
    ANTHROPIC_API_KEY: "a",
  };

  it("default chain: Cloudflare, Google AI Studio, Groq, OpenRouter, custom, then Anthropic", () => {
    const cfg = resolveLlmConfig(env);
    expect(cfg.chain).toEqual([
      { provider: "cloudflare", model: "@cf/google/gemma-4-26b-a4b-it" },
      { provider: "gemini", model: "gemini-3.5-flash-lite" },
      { provider: "groq", model: "openai/gpt-oss-120b" },
      { provider: "openrouter", model: "google/gemma-4-26b-a4b-it:free" },
      { provider: "custom", model: "llama3.3" },
      { provider: "anthropic", model: "claude-haiku-5-5" },
    ]);
    expect(cfg).toMatchObject({ provider: "cloudflare", model: "@cf/google/gemma-4-26b-a4b-it" });
    expect(cfg.message).toMatch(/^LLM extraction: cloudflare, then gemini, then groq, then openrouter, then custom, then anthropic, then rules \(/);
  });

  it("needs every key a provider uses; model env vars override defaults", () => {
    expect(resolveLlmConfig({ CLOUDFLARE_API_TOKEN: "t" }).provider).toBeNull();
    expect(resolveLlmConfig({ LLM_BASE_URL: "http://x/v1" }).provider).toBeNull();
    expect(resolveLlmConfig({ CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_MODEL: "@cf/qwen/qwen3.8-27b" }).model).toBe("@cf/qwen/qwen3.8-27b");
  });

  it("no keys at all still says 'key not set' (CI and the UI look for it)", () => {
    const cfg = resolveLlmConfig({});
    expect(cfg).toMatchObject({ provider: null, chain: [] });
    expect(cfg.message).toMatch(/^LLM key not set \(CLOUDFLARE_API_TOKEN, GEMINI_API_KEY.*\): using rule-based extraction$/);
  });

  it("PAKKA_LLM_PROVIDER forces one provider, an order, or rules", () => {
    expect(resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: "groq" }).chain.map((t) => t.provider)).toEqual(["groq"]);
    expect(resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: "google, cf" }).chain.map((t) => t.provider)).toEqual(["gemini", "cloudflare"]);
    expect(resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: "rules" }).chain).toEqual([]);
    expect(resolveLlmConfig({ PAKKA_LLM_PROVIDER: "cloudflare" }).message).toMatch(/CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN key not set/);
    expect(resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: "gpt5" }).message).toMatch(/unknown PAKKA_LLM_PROVIDER gpt5/);
  });

  it("each preset calls the right endpoint with the right key and reasoning settings", async () => {
    const { impl, seen } = stubFetch(chat("{}"));
    for (const c of clientsFromConfig(resolveLlmConfig({ ...env, PAKKA_LLM_PROVIDER: "cloudflare,groq,openrouter,custom" }), env, impl)) await c.complete("s", "u");
    expect(seen.map((s) => [s.url, (s.init.headers as Record<string, string>).authorization])).toEqual([
      ["https://api.cloudflare.com/client/v4/accounts/acc123/ai/v1/chat/completions", "Bearer cf-tok"],
      ["https://api.groq.com/openai/v1/chat/completions", "Bearer gq"],
      ["https://openrouter.ai/api/v1/chat/completions", "Bearer or"],
      ["http://localhost:11434/v1/chat/completions", undefined],
    ]);
    // Thinking is switched off where each server supports it; gpt-oss on Groq reasons as little as possible.
    expect(seen[0].body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect((seen[0].body.messages as Array<{ content: string }>)[1].content).toBe("u");
    expect(seen[1].body.reasoning_effort).toBe("low");
    expect(seen[2].body.reasoning).toEqual({ enabled: false });
    expect(seen[3].body.chat_template_kwargs).toEqual({ enable_thinking: false });

    // Qwen3 on a custom server (e.g. Ollama, which ignores chat_template_kwargs) also gets /no_think.
    const customQwen = stubFetch(chat("{}"));
    await clientFor({ provider: "custom", model: "qwen3:30b" }, env, customQwen.impl).complete("s", "u");
    expect((customQwen.seen[0].body.messages as Array<{ content: string }>)[1].content).toMatch(/\/no_think$/);

    const groqQwen = stubFetch(chat("{}"));
    await clientFor({ provider: "groq", model: "qwen/qwen3-32b" }, env, groqQwen.impl).complete("s", "u");
    expect(groqQwen.seen[0].body.reasoning_effort).toBe("none");
    expect((groqQwen.seen[0].body.messages as Array<{ content: string }>)[1].content).toBe("u");
  });

  it("Gemma on AI Studio gets the brief in the user turn (no system instruction or JSON mode)", async () => {
    const { impl, seen } = stubFetch(() => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] })));
    await geminiClient("g", "gemma-4-26b-a4b-it", impl).complete("SYS", "USR");
    await geminiClient("g", "gemini-3.5-flash-lite", impl).complete("SYS", "USR");
    expect(seen[0].body.systemInstruction).toBeUndefined();
    expect(JSON.stringify(seen[0].body.contents)).toContain("SYS\\n\\nUSR");
    expect(seen[1].body).toMatchObject({ systemInstruction: { parts: [{ text: "SYS" }] }, generationConfig: { responseMimeType: "application/json" } });
  });
});

describe("fallback chain", () => {
  function scripted(name: string, ...replies: Array<string | Error>): LlmClient & { calls: number } {
    const c = {
      name,
      calls: 0,
      async complete() {
        const r = replies[Math.min(c.calls++, replies.length - 1)];
        if (r instanceof Error) throw r;
        return r;
      },
    };
    return c;
  }
  const say = (ex: ReturnType<typeof llmExtractor>, text = "Kolam 5 kilo de do") =>
    processUtterance(createConversation("household"), { speaker: "buyer", text }, { catalogue, extractor: ex });

  it("moves on after a 429, 5xx, timeout or unusable output, and names the provider that answered", async () => {
    for (const failure of [new LlmHttpError("cf", 429), new LlmHttpError("cf", 503), Object.assign(new Error("timed out"), { name: "TimeoutError" }), "Sorry, I cannot help", '{"actions":[{"type":"confirm","ref":{"label":"x","skuIds":["nope"]}}]}']) {
      const first = scripted("cf", failure);
      const second = scripted("gemini", KOLAM_5);
      const r = await say(llmExtractor([first, second], { cooldowns: new Map() }));
      expect(r.line.extractor).toBe("gemini");
      expect(first.calls + second.calls).toBe(2);
      expect(r.state.candidates[0]).toMatchObject({ skuId: "rice-kolam", state: "confirmed" });
      expect(r.state.warnings).toEqual([]);
    }
  });

  it("falls back to the rules when every provider fails, listing why", async () => {
    const r = await say(llmExtractor([scripted("cf", new LlmHttpError("cf", 429)), scripted("gemini", "not json")], { cooldowns: new Map() }));
    expect(r.line.extractor).toBe("rules");
    expect(r.state.warnings[0]).toMatch(/cf: cf HTTP 429; gemini: no JSON/);
    expect(r.state.candidates[0]).toMatchObject({ skuId: "rice-kolam", state: "confirmed" });
  });

  it("skips a rate-limited provider until its Retry-After has passed", async () => {
    let t = 0;
    const cooldowns = new Map<string, number>();
    const first = scripted("cf", new LlmHttpError("cf", 429, 30), KOLAM_5);
    const second = scripted("gemini", KOLAM_5);
    const ex = () => llmExtractor([first, second], { cooldowns, now: () => t });
    await say(ex());
    t = 29_000;
    expect((await say(ex())).line.extractor).toBe("gemini");
    expect(first.calls).toBe(1);
    t = 31_000;
    expect((await say(ex())).line.extractor).toBe("cf");
    expect(first.calls).toBe(2);
  });

  it("an invalid key cools down for longer; bad output does not cool a provider down", async () => {
    const cooldowns = new Map<string, number>();
    await say(llmExtractor([scripted("cf", new LlmHttpError("cf", 401)), scripted("bad", "nope"), scripted("ok", KOLAM_5)], { cooldowns, now: () => 0 }));
    expect([...cooldowns]).toEqual([["cf", 600_000]]);
  });

  it("stops asking further providers once the line has taken too long", async () => {
    let t = 0;
    const slow: LlmClient = {
      name: "slow",
      async complete() {
        t += 30_000;
        throw new LlmHttpError("slow", 504);
      },
    };
    const next = scripted("next", KOLAM_5);
    const r = await say(llmExtractor([slow, next], { cooldowns: new Map(), now: () => t, deadlineMs: 25_000 }));
    expect(next.calls).toBe(0);
    expect(r.line.extractor).toBe("rules");
    expect(r.state.warnings[0]).toMatch(/next: skipped, line took over 25s/);
  });
});
