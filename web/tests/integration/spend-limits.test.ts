/**
 * Every Claude call must reach the daily spend count, however it ends, and one
 * request must stay inside its own limits however often Claude pauses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/anthropic", () => ({ anthropic: { messages: { create: vi.fn() } } }));

import { after, NextRequest } from "next/server";
import { POST as chat } from "@/app/api/chat/route";
import { POST as fast } from "@/app/api/fast/route";
import { anthropic } from "@/lib/anthropic";
import { resetRateLimitStores } from "@/lib/rate-limit";
import { checkSpend, recordSpend, resetSpendStores } from "@/lib/spend-ledger";

const create = vi.mocked(anthropic.messages.create);
const spent = async () => (await checkSpend("127.0.0.1", 0)).ipSpendUsd;

const request = (path: string, body: object) =>
  new NextRequest(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) });
const postFast = () => fast(request("/api/fast", { idea: "A tool that chases late invoices" }));
const postChat = (phase = "research") =>
  chat(request("/api/chat", {
    sessionId: "s1",
    phase,
    scores: { desirability: null, viability: null, feasibility: null },
    messages: [{ role: "user", content: "An idea" }],
  }));

const start = (input_tokens = 1000) => ({ type: "message_start", message: { usage: { input_tokens, output_tokens: 1 } } });
const text = (t: string) => [
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } },
  { type: "content_block_stop", index: 0 },
];
const end = (stop_reason: string, usage: object = {}) => ({
  type: "message_delta",
  delta: { stop_reason },
  usage: { input_tokens: 1000, output_tokens: 1000, ...usage },
});

/** Like the SDK's stream: on abort it ends quietly, it does not throw. */
function endsQuietlyOnAbort(events: unknown[]) {
  create.mockImplementationOnce((async (_params: unknown, { signal }: { signal: AbortSignal }) =>
    (async function* () {
      yield* events;
      if (!signal.aborted) await new Promise((resolve) => signal.addEventListener("abort", resolve));
    })()) as never);
}
function replies(events: unknown[]) {
  create.mockImplementationOnce((async () => (async function* () { yield* events; })()) as never);
}

/** Reads until some of the answer has arrived, then leaves. */
async function leaveMidAnswer(res: Response) {
  const reader = res.body!.getReader();
  await reader.read();
  await reader.cancel();
}

beforeEach(() => {
  vi.clearAllMocks();
  create.mockReset();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  resetRateLimitStores();
  resetSpendStores();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("an answer that stops before Claude reports its usage", () => {
  it("counts the estimate when the visitor leaves", async () => {
    endsQuietlyOnAbort([start(), ...text("Half an ans")]);
    await leaveMidAnswer(await postFast());
    await vi.waitFor(async () => expect(await spent()).toBeCloseTo(0.15, 5));

    endsQuietlyOnAbort([start(), ...text("Half an ans")]);
    await leaveMidAnswer(await postChat());
    await vi.waitFor(async () => expect(await spent()).toBeCloseTo(0.65, 5));
  });

  it("counts what was already used when that is more than the estimate", async () => {
    endsQuietlyOnAbort([start(100_000), ...text("Half an ans")]);
    await leaveMidAnswer(await postChat("discovery")); // estimate $0.05, input alone is $0.20
    await vi.waitFor(async () => expect(await spent()).toBeGreaterThanOrEqual(0.2));
  });

  it("counts the estimate when the visitor leaves before the answer starts", async () => {
    create.mockImplementationOnce(((_params: unknown, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("Request was aborted."))))) as never);
    await (await postFast()).body!.cancel();
    await vi.waitFor(async () => expect(await spent()).toBeCloseTo(0.15, 5));
  });

  it("keeps the function running until the count is saved", async () => {
    endsQuietlyOnAbort([start(), ...text("Half an ans")]);
    const res = await postFast();
    const saved = (vi.mocked(after).mock.calls[0][0] as () => Promise<void>)();
    await leaveMidAnswer(res);
    await saved;
    expect(await spent()).toBeCloseTo(0.15, 5);
  });

  it("counts a finished answer at its real cost, even if the visitor leaves at the last moment", async () => {
    endsQuietlyOnAbort([start(), ...text("All of it"), end("end_turn")]);
    await leaveMidAnswer(await postChat());
    await vi.waitFor(async () => expect(await spent()).toBeCloseTo(0.012, 5));
  });

  it("says so on a timeout, and does not report the answer as done", async () => {
    vi.useFakeTimers();
    endsQuietlyOnAbort([start(), ...text("Half an ans")]);
    const body = (await postFast()).text();
    await vi.advanceTimersByTimeAsync(200_000);
    expect(await body).toContain("timed out");
    expect(await body).not.toContain('"type":"done"');
    expect(await spent()).toBeCloseTo(0.15, 5);
  });

  it("does the same when the connection just ends with no stop reason", async () => {
    replies([start(), ...text("Half an ans")]);
    const body = await (await postFast()).text();
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('"type":"done"');
    expect(await spent()).toBeCloseTo(0.15, 5);
  });
});

describe("a request that Claude pauses", () => {
  it("shares one token limit across the turns, and keeps the search limit as it is", async () => {
    replies([start(), ...text("a"), end("pause_turn", { output_tokens: 10_000 })]);
    replies([start(), ...text("b"), end("pause_turn", { output_tokens: 15_000 })]);
    replies([start(), ...text("c"), end("end_turn")]);
    await (await postChat()).text();
    expect(create.mock.calls.map(([p]) => p.max_tokens)).toEqual([32_000, 22_000, 7_000]);
    // Anthropic counts searches from earlier in a paused turn against max_uses itself
    for (const [p] of create.mock.calls) expect(p.tools).toEqual([expect.objectContaining({ max_uses: 12 })]);
  });

  it("stops when the tokens are used up", async () => {
    replies([start(), ...text("a"), end("pause_turn", { output_tokens: 16_000 })]);
    const body = await (await postFast()).text();
    expect(create).toHaveBeenCalledTimes(1);
    expect(body).toContain("cut off");
    expect(await spent()).toBeCloseTo(0.162, 5);
  });

  it("stops when it has used up what was left of the day's budget", async () => {
    await recordSpend("127.0.0.1", 0.8);
    // $0.202: over the $0.20 this visitor had left
    replies([start(), ...text("a"), end("pause_turn", { input_tokens: 96_000 })]);
    const body = await (await postFast()).text();
    expect(create).toHaveBeenCalledTimes(1);
    expect(body).toContain("budget");
    expect(await spent()).toBeCloseTo(1.002, 5);
  });
});

describe("a daily ceiling of 0", () => {
  it.each([
    ["Fast Check", postFast],
    ["the first chat message", () => postChat("brain_dump")],
    ["chat", () => postChat("discovery")],
    ["research", () => postChat("research")],
  ])("turns %s away without calling Claude", async (_name, post) => {
    vi.stubEnv("DAILY_SPEND_CEILING_USD", "0");
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ reason: "global_cap" });
    expect(create).not.toHaveBeenCalled();
  });
});
