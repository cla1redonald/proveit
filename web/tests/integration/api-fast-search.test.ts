import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/anthropic", () => ({ anthropic: { messages: { create: vi.fn() } } }));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/fast/route";
import { anthropic } from "@/lib/anthropic";
import { resetRateLimitStores } from "@/lib/rate-limit";
import { checkSpend, resetSpendStores } from "@/lib/spend-ledger";

const create = vi.mocked(anthropic.messages.create);
const run = async () => {
  const req = new NextRequest("http://localhost/api/fast", {
    method: "POST",
    body: JSON.stringify({ idea: "A tool that chases late invoices" }),
  });
  return (await POST(req)).text();
};
async function* reply(events: unknown[], stop: string, usage: object = { output_tokens: 1000 }) {
  yield { type: "message_start", message: { usage: { input_tokens: 10_000, output_tokens: 1 } } };
  yield* events;
  yield { type: "message_delta", delta: { stop_reason: stop }, usage };
}
const text = (index: number, t: string) => [
  { type: "content_block_start", index, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index, delta: { type: "text_delta", text: t } },
  { type: "content_block_stop", index },
];

describe("POST /api/fast, searching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStores();
    resetSpendStores();
  });

  it("searches, and sends thinking back untouched when a run pauses", async () => {
    create.mockResolvedValueOnce(reply([
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Look for rivals" } },
      { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig-1" } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "server_tool_use", id: "s1", name: "web_search", input: {} } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"query":"invoice tools"}' } },
      { type: "content_block_stop", index: 1 },
    ], "pause_turn", { output_tokens: 1000, server_tool_use: { web_search_requests: 1 } }) as never);
    create.mockResolvedValueOnce(reply(text(0, "Three rivals."), "end_turn") as never);

    const out = await run();
    expect(create.mock.calls[0][0].tools).toEqual([expect.objectContaining({ name: "web_search" })]);
    expect(out).toContain('"query":"invoice tools"');
    expect(out).toContain('"searching","active":false');
    expect(out).toContain("Three rivals.");
    expect(create.mock.calls[1][0].messages[1]).toEqual({
      role: "assistant",
      content: [
        { type: "thinking", thinking: "Look for rivals", signature: "sig-1" },
        { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "invoice tools" } },
      ],
    });
    // Two calls of 10k in and 1k out at $2/$10 per million, plus one search
    expect((await checkSpend("127.0.0.1", 0)).ipSpendUsd).toBeCloseTo(0.07, 5);
  });

  it("says so when the answer is cut off", async () => {
    create.mockResolvedValueOnce(reply(text(0, "Half an ans"), "max_tokens") as never);
    const out = await run();
    expect(out).toContain("cut off");
    expect(out).not.toContain('"type":"done"');
  });

  it("says so when Claude declines", async () => {
    create.mockResolvedValueOnce(reply([], "refusal") as never);
    const out = await run();
    expect(out).toContain("Claude declined");
    expect(out).not.toContain('"type":"done"');
  });
});
