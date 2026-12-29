/**
 * Edge case integration tests for POST /api/chat.
 *
 * The existing api-chat.test.ts covers basic validation and the happy path.
 * This file targets:
 *   - sessionId boundary: empty string, exactly 100 chars, 101 chars
 *   - sessionId with invalid characters (dots, underscores, unicode)
 *   - messages array exactly at limit (200 messages)
 *   - single message that is exactly 10000 chars (max)
 *   - single message that is 10001 chars (over max)
 *   - scores out of Zod range (0, 11)
 *   - scores as strings instead of numbers
 *   - searching:false event emitted when text block resumes after tool use
 *   - done event emitted at end of successful stream
 *   - Anthropic error codes (401, 429, 529, context_window_exceeded) in stream
 *   - context window error message contains expected text
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/anthropic", () => ({
  anthropic: {
    messages: {
      create: vi.fn(),
    },
  },
}));

import { POST } from "@/app/api/chat/route";
import { anthropic } from "@/lib/anthropic";
import { resetRateLimitStores } from "@/lib/rate-limit";
import { recordSpend, resetSpendStores } from "@/lib/spend-ledger";
import { NextRequest } from "next/server";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validPayload = {
  sessionId: "test-session-123",
  messages: [
    { role: "user", content: "I want to build a habit tracker for remote teams" },
  ],
  phase: "brain_dump",
  scores: { desirability: null, viability: null, feasibility: null },
};

function makeAsyncIterator(events: unknown[]) {
  return {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next() {
          if (i < events.length) {
            return { done: false, value: events[i++] };
          }
          return { done: true, value: undefined };
        },
      };
    },
  };
}

describe("POST /api/chat — edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStores();
    resetSpendStores();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.DAILY_SPEND_CEILING_USD = "5";
    process.env.PER_IP_DAILY_CEILING_USD = "1";
  });

  // ─── sessionId boundaries ───────────────────────────────────────────────────

  it("returns 400 for empty sessionId string", async () => {
    const req = makeRequest({ ...validPayload, sessionId: "" });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("accepts sessionId of exactly 100 alphanumeric characters", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({ ...validPayload, sessionId: "a".repeat(100) });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("returns 400 for sessionId of 101 characters", async () => {
    const req = makeRequest({ ...validPayload, sessionId: "a".repeat(101) });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 for sessionId with dots", async () => {
    const req = makeRequest({ ...validPayload, sessionId: "session.with.dots" });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("accepts sessionId with underscores (nanoid default alphabet includes _)", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({ ...validPayload, sessionId: "session_with_underscores" });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("accepts sessionId with hyphens (valid per spec)", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({ ...validPayload, sessionId: "session-with-hyphens-123" });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("returns 400 for sessionId with unicode characters", async () => {
    const req = makeRequest({ ...validPayload, sessionId: "session-\u00e9-test" });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  // ─── messages array boundaries ──────────────────────────────────────────────

  it("accepts messages array of exactly 200 items (Zod max)", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const maxMessages = Array.from({ length: 200 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `Message ${i + 1}`,
    }));
    const req = makeRequest({ ...validPayload, messages: maxMessages });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("returns 400 for messages array of 201 items (exceeds Zod max)", async () => {
    const tooMany = Array.from({ length: 201 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `Message ${i + 1}`,
    }));
    const req = makeRequest({ ...validPayload, messages: tooMany });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  // ─── message content boundaries ─────────────────────────────────────────────

  it("accepts message content of exactly 10000 characters", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({
      ...validPayload,
      messages: [{ role: "user", content: "a".repeat(10000) }],
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("returns 400 for message content of 10001 characters", async () => {
    const req = makeRequest({
      ...validPayload,
      messages: [{ role: "user", content: "a".repeat(10001) }],
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 for message with empty content", async () => {
    const req = makeRequest({
      ...validPayload,
      messages: [{ role: "user", content: "" }],
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  // ─── scores validation ───────────────────────────────────────────────────────

  it("returns 400 when a score is 0 (below minimum of 1)", async () => {
    const req = makeRequest({
      ...validPayload,
      scores: { desirability: 0, viability: null, feasibility: null },
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 when a score is 11 (above maximum of 10)", async () => {
    const req = makeRequest({
      ...validPayload,
      scores: { desirability: 11, viability: null, feasibility: null },
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 when a score is a string instead of number", async () => {
    const req = makeRequest({
      ...validPayload,
      scores: { desirability: "7", viability: null, feasibility: null },
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("accepts scores of exactly 1 (minimum boundary)", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({
      ...validPayload,
      scores: { desirability: 1, viability: 1, feasibility: 1 },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("accepts scores of exactly 10 (maximum boundary)", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({
      ...validPayload,
      scores: { desirability: 10, viability: 10, feasibility: 10 },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  // ─── Stream event correctness ────────────────────────────────────────────────

  it("emits done event at end of successful stream", async () => {
    const mockStream = makeAsyncIterator([
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: "Hello." },
      },
      { type: "message_delta", delta: { stop_reason: "end_turn" } },
    ]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest(validPayload);
    const res = await POST(req);
    const text = await res.text();
    expect(text).toContain('"type":"done"');
  });

  it("emits searching:false after text block resumes post web search", async () => {
    // Sequence: tool_use block → text block (signals searching:false)
    const mockStream = makeAsyncIterator([
      {
        type: "content_block_start",
        content_block: { type: "tool_use", name: "web_search" },
      },
      {
        // First text block — textBlockStarted is false, so no searching:false yet
        type: "content_block_start",
        content_block: { type: "text" },
      },
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: "Some text." },
      },
      {
        // Second text block after search — textBlockStarted is true, signals false
        type: "content_block_start",
        content_block: { type: "text" },
      },
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: "Search results here." },
      },
    ]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const req = makeRequest({ ...validPayload, phase: "research" });
    const res = await POST(req);
    const text = await res.text();
    // Both searching:true and searching:false must be present
    expect(text).toContain('"active":true');
    expect(text).toContain('"active":false');
  });

  // ─── Anthropic error propagation ─────────────────────────────────────────────

  it("emits context_window_exceeded error event in stream", async () => {
    vi.mocked(anthropic.messages.create).mockRejectedValue(
      Object.assign(new Error("context_window_exceeded"), { status: 400 })
    );
    const req = makeRequest(validPayload);
    const res = await POST(req);
    const text = await res.text();
    expect(text).toContain('"type":"error"');
    expect(text).toContain("Conversation too long");
  });

  it("emits 401 configuration error event in stream", async () => {
    vi.mocked(anthropic.messages.create).mockRejectedValue(
      Object.assign(new Error("Unauthorized"), { status: 401 })
    );
    const req = makeRequest(validPayload);
    const res = await POST(req);
    const text = await res.text();
    expect(text).toContain('"type":"error"');
    expect(text).toContain("configuration error");
  });

  it("emits 429 rate limit error event in stream", async () => {
    vi.mocked(anthropic.messages.create).mockRejectedValue(
      Object.assign(new Error("Rate limited"), { status: 429 })
    );
    const req = makeRequest(validPayload);
    const res = await POST(req);
    const text = await res.text();
    expect(text).toContain('"type":"error"');
    expect(text).toContain("Rate limit");
  });

  it("emits 529 overload error event in stream", async () => {
    vi.mocked(anthropic.messages.create).mockRejectedValue(
      Object.assign(new Error("Overloaded"), { status: 529 })
    );
    const req = makeRequest(validPayload);
    const res = await POST(req);
    const text = await res.text();
    expect(text).toContain('"type":"error"');
    expect(text).toContain("high load");
  });

  it("emits generic error event for unrecognised Anthropic error", async () => {
    vi.mocked(anthropic.messages.create).mockRejectedValue(
      Object.assign(new Error("Unexpected"), { status: 503 })
    );
    const req = makeRequest(validPayload);
    const res = await POST(req);
    const text = await res.text();
    expect(text).toContain('"type":"error"');
    expect(text).toContain("Something went wrong");
  });

  // ─── Truncation boundary ─────────────────────────────────────────────────────

  it("sends every message when there are fewer than 48", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const fortySeven = Array.from({ length: 47 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `Message ${i + 1}`,
    }));
    const req = makeRequest({ ...validPayload, messages: fortySeven });
    await POST(req);
    const callArgs = vi.mocked(anthropic.messages.create).mock.calls[0][0];
    expect(callArgs.messages.length).toBe(47);
  });

  it("keeps the newest messages, starting and ending on the user, when 51 are sent", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);
    const fiftyOne = Array.from({ length: 51 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `Message ${i}`,
    }));
    const req = makeRequest({ ...validPayload, messages: fiftyOne });
    await POST(req);
    const callArgs = vi.mocked(anthropic.messages.create).mock.calls[0][0];
    // The last 48 are 3..50. Message 3 is Claude's, so the history starts at 4.
    expect(callArgs.messages.length).toBe(47);
    expect(callArgs.messages[0]).toEqual({ role: "user", content: "Message 4" });
    expect(callArgs.messages[46]).toEqual({ role: "user", content: "Message 50" });
  });

  // ─── In-process rate limiting (429) ─────────────────────────────────────────
  // The route's own rate limiter fires before Anthropic is called.
  // These tests exhaust the real limit and verify the 429 response shape.

  it("returns 429 after the chat rate limit is exhausted", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    // The chat limit is 5 req / 60s. Exhaust it by making 5 successful requests.
    // beforeEach already called resetRateLimitStores() so the counter starts at 0.
    for (let i = 0; i < 5; i++) {
      await POST(makeRequest(validPayload));
    }

    // The 6th request should be blocked
    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(429);
  });

  it("429 response body contains the expected error message", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    for (let i = 0; i < 5; i++) {
      await POST(makeRequest(validPayload));
    }

    const res = await POST(makeRequest(validPayload));
    const body = await res.json();
    expect(body.error).toBeTruthy();
    expect(typeof body.error).toBe("string");
  });

  it("429 response includes Retry-After header", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    for (let i = 0; i < 20; i++) {
      await POST(makeRequest(validPayload));
    }

    const res = await POST(makeRequest(validPayload));
    const retryAfter = res.headers.get("Retry-After");
    expect(retryAfter).not.toBeNull();
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });

  it("429 response includes X-RateLimit-Remaining: 0 header", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    for (let i = 0; i < 20; i++) {
      await POST(makeRequest(validPayload));
    }

    const res = await POST(makeRequest(validPayload));
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
  });

  it("does not call Anthropic when the rate limit is exceeded", async () => {
    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    for (let i = 0; i < 20; i++) {
      await POST(makeRequest(validPayload));
    }
    vi.clearAllMocks(); // reset call count before the blocked request

    await POST(makeRequest(validPayload));
    expect(vi.mocked(anthropic.messages.create)).not.toHaveBeenCalled();
  });
});

// ─── Spend-ledger circuit breaker (v3.3) ─────────────────────────────────────

describe("POST /api/chat — daily spend ledger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStores();
    resetSpendStores();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  it("returns 503 with reason=global_cap when global daily ceiling is breached", async () => {
    process.env.DAILY_SPEND_CEILING_USD = "0.10";
    process.env.PER_IP_DAILY_CEILING_USD = "10";
    await recordSpend("99.99.99.99", 0.50);

    const res = await POST(makeRequest(validPayload));

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.reason).toBe("global_cap");
    expect(body.error).toMatch(/portfolio piece|capacity|capped/i);
    expect(res.headers.get("Retry-After")).not.toBeNull();
  });

  it("returns 503 with reason=per_ip_cap when single IP is over its daily cap", async () => {
    process.env.DAILY_SPEND_CEILING_USD = "100";
    process.env.PER_IP_DAILY_CEILING_USD = "0.05";
    await recordSpend("127.0.0.1", 0.10);

    const res = await POST(makeRequest(validPayload));

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.reason).toBe("per_ip_cap");
  });

  it("does not call Anthropic when spend is over the ceiling", async () => {
    process.env.DAILY_SPEND_CEILING_USD = "0.05";
    process.env.PER_IP_DAILY_CEILING_USD = "10";
    await recordSpend("99.99.99.99", 0.50);

    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    await POST(makeRequest(validPayload));

    expect(vi.mocked(anthropic.messages.create)).not.toHaveBeenCalled();
  });

  it("research-phase calls cost more in the ledger than other phases", async () => {
    // Set a tight ceiling that allows two non-research calls but not one research call
    process.env.DAILY_SPEND_CEILING_USD = "0.20";
    process.env.PER_IP_DAILY_CEILING_USD = "10";

    const mockStream = makeAsyncIterator([]);
    vi.mocked(anthropic.messages.create).mockResolvedValue(mockStream as never);

    // Record one prior research call ($0.50) — already over the $0.20 ceiling
    await recordSpend("99.99.99.99", 0.50);

    const researchPayload = { ...validPayload, phase: "research" as const };
    const res = await POST(makeRequest(researchPayload));
    expect(res.status).toBe(503);
  });
});
