/** The research step: what Claude is sent, paused turns, and what is recorded as spent. */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/anthropic", () => ({ anthropic: { messages: { create: vi.fn() } } }));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/chat/route";
import { anthropic } from "@/lib/anthropic";
import { resetRateLimitStores } from "@/lib/rate-limit";
import { checkSpend, resetSpendStores } from "@/lib/spend-ledger";

const create = vi.mocked(anthropic.messages.create);

const post = (over: object) =>
  POST(
    new NextRequest("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        sessionId: "s1",
        phase: "research",
        scores: { desirability: null, viability: null, feasibility: null },
        messages: [
          { role: "user", content: "An idea" },
          { role: "assistant", content: "I'm going to research this now." },
        ],
        ...over,
      }),
    })
  );

async function* stream(events: unknown[]) {
  yield* events;
}

const start = { type: "message_start", message: { usage: { input_tokens: 1000, output_tokens: 1 } } };
const text = (t: string, index = 0) => [
  { type: "content_block_start", index, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index, delta: { type: "text_delta", text: t } },
  { type: "content_block_stop", index },
];
const end = (stop_reason: string) => ({
  type: "message_delta",
  delta: { stop_reason },
  usage: { input_tokens: 20_000, output_tokens: 1000, server_tool_use: { web_search_requests: 2 } },
});

describe("POST /api/chat, research", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    resetRateLimitStores();
    resetSpendStores();
  });

  it("ends the conversation on a user message, because Sonnet 4.6 rejects anything else", async () => {
    create.mockResolvedValue(stream([start, ...text("Found it"), end("end_turn")]) as never);
    await (await post({})).text();
    const { messages } = create.mock.calls[0][0];
    expect(messages).toHaveLength(3);
    expect(messages[2].role).toBe("user");
  });

  it("carries on after a paused turn, sending back what Claude had so far", async () => {
    const search = [
      { type: "content_block_start", index: 1, content_block: { type: "server_tool_use", id: "t1", name: "web_search", input: {} } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"query":' } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"rivals"}' } },
      { type: "content_block_stop", index: 1 },
    ];
    create
      .mockResolvedValueOnce(stream([start, ...text("First. "), ...search, end("pause_turn")]) as never)
      .mockResolvedValueOnce(stream([start, ...text("Second."), end("end_turn")]) as never);

    const body = await (await post({})).text();

    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].messages.at(-1)).toEqual({
      role: "assistant",
      content: [
        { type: "text", text: "First. " },
        { type: "server_tool_use", id: "t1", name: "web_search", input: { query: "rivals" } },
      ],
    });
    expect(body).toContain("First. ");
    expect(body).toContain("Second.");
    expect(body.match(/"type":"done"/g)).toHaveLength(1);
  });

  it("accepts a long earlier reply from Claude, but not a user message that long", async () => {
    create.mockImplementation((async () => stream([start, end("end_turn")])) as never);
    const long = "a".repeat(30_000);
    const ok = await post({ messages: [{ role: "user", content: "Hi" }, { role: "assistant", content: long }, { role: "user", content: "Next" }] });
    expect(ok.status).toBe(200);
    const huge = await post({ messages: [{ role: "user", content: "Hi" }, { role: "assistant", content: "a".repeat(90_000) }, { role: "user", content: "Next" }] });
    expect(huge.status).toBe(200);
    expect(create.mock.calls[1][0].messages[1].content).toHaveLength(60_000);
    expect((await post({ messages: [{ role: "user", content: long }] })).status).toBe(400);
  });

  it("records what the call really cost", async () => {
    create.mockResolvedValue(stream([start, ...text("x"), end("end_turn")]) as never);
    await (await post({})).text();
    // 20,000 in at $3/M + 1,000 out at $15/M + 2 searches at $0.01
    expect((await checkSpend("127.0.0.1", 0)).ipSpendUsd).toBeCloseTo(0.095, 5);
  });

  it("records the estimate when an answer fails partway, and nothing when it never started", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    create.mockRejectedValueOnce(Object.assign(new Error("bad"), { status: 400 }));
    await (await post({})).text();
    expect((await checkSpend("127.0.0.1", 0)).ipSpendUsd).toBe(0);

    create.mockResolvedValueOnce(
      (async function* () {
        yield start;
        throw new Error("dropped");
      })() as never
    );
    const body = await (await post({})).text();
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('"type":"done"');
    expect((await checkSpend("127.0.0.1", 0)).ipSpendUsd).toBeCloseTo(0.5, 5);
  });
});
