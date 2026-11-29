import { describe, expect, it } from "vitest";
import { kvFromEnv, memoryKv, upstashEnv, upstashKv, type Kv } from "../src/server/kv";
import { DEFAULT_RATE_LIMIT, rateLimitFromEnv, takeLlmLine } from "../src/server/ratelimit";
import { fakeUpstash } from "./fake-redis";

/** The behaviour both backends must share. */
async function contract(kv: Kv) {
  expect(await kv.get("missing")).toBeNull();
  await kv.set("a", "1", 60);
  expect(await kv.get("a")).toBe("1");
  expect(await kv.setNx("lock", "me", 1000)).toBe(true);
  expect(await kv.setNx("lock", "you", 1000)).toBe(false);
  await kv.delIf("lock", "you");
  expect(await kv.setNx("lock", "you", 1000)).toBe(false);
  await kv.delIf("lock", "me");
  expect(await kv.setNx("lock", "you", 1000)).toBe(true);
  expect([await kv.incr("n", 60), await kv.incr("n", 60), await kv.incr("n", 60)]).toEqual([1, 2, 3]);
  await kv.rpush("list", "x", 60);
  await kv.rpush("list", "y", 60);
  expect(await kv.lrange("list")).toEqual(["x", "y"]);
  expect(await kv.lrange("nothing")).toEqual([]);
}

describe("memory Kv", () => {
  it("meets the Kv contract", () => contract(memoryKv()));

  it("expires keys, locks and counters", async () => {
    let t = 0;
    const kv = memoryKv(() => t);
    await kv.set("s", "v", 10);
    await kv.setNx("lock", "a", 500);
    await kv.incr("n", 60);
    t = 1000;
    expect(await kv.setNx("lock", "b", 500)).toBe(true);
    expect(await kv.get("s")).toBe("v");
    t = 30_000;
    expect(await kv.incr("n", 60)).toBe(2);
    t = 61_000;
    expect(await kv.get("s")).toBeNull();
    expect(await kv.incr("n", 60)).toBe(1);
  });
});

describe("Upstash Kv", () => {
  it("meets the Kv contract over the REST API", async () => {
    const redis = fakeUpstash();
    await contract(upstashKv("https://eu1-x.upstash.io/", "tok", redis.fetchImpl));
  });

  it("sends commands as string arrays with a bearer token, TTLs on writes, and NX locks", async () => {
    const redis = fakeUpstash();
    const kv = upstashKv("https://eu1-x.upstash.io", "tok", redis.fetchImpl);
    await kv.set("k", "v", 86400);
    await kv.setNx("lock", "t", 45000);
    await kv.incr("c", 120);
    expect(redis.requests).toEqual([
      { url: "https://eu1-x.upstash.io", body: ["SET", "k", "v", "EX", "86400"] },
      { url: "https://eu1-x.upstash.io", body: ["SET", "lock", "t", "PX", "45000", "NX"] },
      { url: "https://eu1-x.upstash.io/pipeline", body: [["SET", "c", "0", "EX", "120", "NX"], ["INCR", "c"]] },
    ]);
  });

  it("surfaces HTTP and command errors", async () => {
    await expect(upstashKv("https://x", "wrong", fakeUpstash().fetchImpl).get("k")).rejects.toThrow(/redis HTTP 401/);
    const errFetch = (async () => Response.json({ error: "WRONGTYPE" })) as unknown as typeof fetch;
    await expect(upstashKv("https://x", "t", errFetch).get("k")).rejects.toThrow(/redis GET: WRONGTYPE/);
  });

  it("is picked from Upstash's or Vercel KV's env names, else memory", () => {
    expect(upstashEnv({ UPSTASH_REDIS_REST_URL: "https://u", UPSTASH_REDIS_REST_TOKEN: "t" })).toEqual({ url: "https://u", token: "t" });
    expect(upstashEnv({ KV_REST_API_URL: "https://k", KV_REST_API_TOKEN: "t2" })).toEqual({ url: "https://k", token: "t2" });
    expect(upstashEnv({ UPSTASH_REDIS_REST_URL: "https://u" })).toBeNull();
    expect(kvFromEnv({}).kind).toBe("memory");
    expect(kvFromEnv({ KV_REST_API_URL: "https://k", KV_REST_API_TOKEN: "t" }).kind).toBe("upstash");
    expect(kvFromEnv({ KV_REST_API_URL: "your-kv-url", KV_REST_API_TOKEN: "t" }).kind).toBe("memory");
  });
});

describe("per-visitor LLM rate limit", () => {
  it("reads limits from env, 0 meaning unlimited, junk meaning the default", () => {
    expect(rateLimitFromEnv({})).toEqual(DEFAULT_RATE_LIMIT);
    expect(rateLimitFromEnv({ PAKKA_LLM_RATE_PER_MIN: "0", PAKKA_LLM_RATE_PER_DAY: "abc" })).toEqual({ perMinute: 0, perDay: DEFAULT_RATE_LIMIT.perDay, globalPerDay: DEFAULT_RATE_LIMIT.globalPerDay });
  });

  it("allows N lines a minute per visitor, then resets next minute", async () => {
    const kv = memoryKv();
    const limit = { perMinute: 2, perDay: 0, globalPerDay: 0 };
    const t0 = Date.UTC(2026, 11, 1, 10, 0, 5);
    const take = (v: string, t = t0) => takeLlmLine(kv, v, limit, t);
    expect([(await take("a")).ok, (await take("a")).ok, (await take("a")).ok]).toEqual([true, true, false]);
    expect(await take("a")).toEqual({ ok: false, reason: "2 lines a minute" });
    expect((await take("b")).ok).toBe(true);
    expect((await take("a", t0 + 60_000)).ok).toBe(true);
  });

  it("caps lines per UTC day", async () => {
    const kv = memoryKv();
    const limit = { perMinute: 0, perDay: 3, globalPerDay: 0 };
    const day = Date.UTC(2026, 11, 1, 9);
    for (let i = 0; i < 3; i++) expect((await takeLlmLine(kv, "a", limit, day + i * 3_600_000)).ok).toBe(true);
    expect(await takeLlmLine(kv, "a", limit, day + 4 * 3_600_000)).toEqual({ ok: false, reason: "3 lines a day" });
    expect((await takeLlmLine(kv, "a", limit, Date.UTC(2026, 11, 2, 0, 1))).ok).toBe(true);
  });
});
