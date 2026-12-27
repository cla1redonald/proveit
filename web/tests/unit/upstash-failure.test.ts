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

describe("costFromUsage", () => {
  it("prices tokens and searches", () => {
    expect(costFromUsage({ inputTokens: 100_000, outputTokens: 4_000, webSearches: 9 })).toBeCloseTo(0.33, 5);
  });
});
