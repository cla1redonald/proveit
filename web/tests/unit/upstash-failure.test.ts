/**
 * When Upstash answers with something its library cannot read, or not at all, the site must
 * keep working AND the limits must keep holding. On 2026-12-27 every request was a 500.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

import { checkRateLimit, resetRateLimitStores } from "@/lib/rate-limit";
import { checkSpend, costFromUsage, recordSpend, resetSpendStores } from "@/lib/spend-ledger";

describe("a broken Upstash", () => {
  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://upstash.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test");
    resetRateLimitStores();
    resetSpendStores();
    vi.spyOn(console, "error").mockImplementation(() => {});
    // 200 with an object where the library expects a list: "map is not a function"
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetRateLimitStores();
    resetSpendStores();
  });

  it("still allows requests, and still blocks past the limit", async () => {
    expect((await checkRateLimit("1.1.1.1", "chat", 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("1.1.1.1", "chat", 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("1.1.1.1", "chat", 2, 60_000)).allowed).toBe(false);
    expect(fetch).toHaveBeenCalled(); // it did try Upstash
  });

  it("still enforces the spend ceiling", async () => {
    expect((await checkSpend("1.1.1.1", 0.5)).allowed).toBe(true);
    await recordSpend("1.1.1.1", 0.8);
    const blocked = await checkSpend("1.1.1.1", 0.5);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("per_ip_cap");
  });

  it("counts on from the last known total when Upstash fails later", async () => {
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const one = { result: "0.9" };
      return new Response(JSON.stringify(Array.isArray(body[0]) ? body.map(() => one) : one), { status: 200 });
    });
    expect((await checkSpend("1.1.1.1", 0.05)).ipSpendUsd).toBeCloseTo(0.9, 5);
    vi.mocked(fetch).mockRejectedValue(new Error("down"));
    expect((await checkSpend("1.1.1.1", 0.5)).reason).toBe("per_ip_cap");
  });
});

describe("spend that Upstash did not save", () => {
  let stored: Record<string, number>;
  let writes: "ok" | "fail";

  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://upstash.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test");
    resetSpendStores();
    vi.spyOn(console, "error").mockImplementation(() => {});
    stored = {};
    writes = "ok";
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const run = ([command, key, amount]: [string, string, string]) => {
        if (command.toLowerCase() === "get") return { result: stored[key] === undefined ? null : String(stored[key]) };
        if (writes === "fail") return { error: "READONLY" };
        if (command.toLowerCase() === "expire") return { result: 1 };
        stored[key] = (stored[key] ?? 0) + Number(amount);
        return { result: String(stored[key]) };
      };
      if (Array.isArray(body[0])) return new Response(JSON.stringify(body.map(run)));
      const one = run(body);
      return new Response(JSON.stringify(one), { status: "error" in one ? 400 : 200 });
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetSpendStores();
  });

  const total = async () => (await checkSpend("1.1.1.1", 0)).ipSpendUsd;
  const setStored = (usd: number) => {
    for (const key of Object.keys(stored)) stored[key] = usd;
  };

  it("still counts while reads work and writes fail", async () => {
    await recordSpend("1.1.1.1", 0.3);
    writes = "fail";
    await recordSpend("1.1.1.1", 0.4);
    expect(await total()).toBeCloseTo(0.7, 5);
    await recordSpend("1.1.1.1", 0.2);
    expect(await total()).toBeCloseTo(0.9, 5); // the check above must not have reset it
    expect((await checkSpend("1.1.1.1", 0.15)).reason).toBe("per_ip_cap");
  });

  it("adds to what other instances have saved meanwhile", async () => {
    await recordSpend("1.1.1.1", 0.1);
    writes = "fail";
    await recordSpend("1.1.1.1", 0.4);
    setStored(0.5);
    expect(await total()).toBeCloseTo(0.9, 5);
  });

  it("is saved with the next write that works, once", async () => {
    writes = "fail";
    await recordSpend("1.1.1.1", 0.4);
    writes = "ok";
    await recordSpend("1.1.1.1", 0.1);
    await recordSpend("1.1.1.1", 0.1);
    expect(Object.values(stored)).toHaveLength(2);
    for (const usd of Object.values(stored)) expect(usd).toBeCloseTo(0.6, 5);
    expect(await total()).toBeCloseTo(0.6, 5);
  });

  it("is never lowered by a read that is behind", async () => {
    await recordSpend("1.1.1.1", 0.6);
    setStored(0.2);
    expect(await total()).toBeCloseTo(0.6, 5);
  });
});

describe("costFromUsage", () => {
  it("prices tokens and searches", () => {
    expect(costFromUsage({ inputTokens: 100_000, outputTokens: 4_000, webSearches: 9 })).toBeCloseTo(0.33, 5);
  });
});
