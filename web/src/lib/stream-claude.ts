import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { anthropic } from "@/lib/anthropic";
import { ResponseCollector } from "@/lib/response-collector";
import { costFromUsage } from "@/lib/spend-ledger";

const MAX_CONTINUATIONS = 3;
const TOO_LONG = "The answer was cut off because it got too long. Please try again.";

/** Claude replied but did not finish. The message is written for the visitor. */
export class UnfinishedError extends Error {}

/** Running cost of one visitor request, kept up to date while it streams. */
export interface StreamCost {
  /** Responses that finished, at their real cost. */
  spent: number;
  /** True while a response is streaming: it is billed, but its usage only arrives at the end. */
  unfinished: boolean;
  /** What the unfinished response has cost at the least. */
  unfinishedSoFar: number;
}

/** What to record for the request, with `estimate` standing in for a response that was cut off. */
export function costToRecord(cost: StreamCost, estimate: number): number {
  return cost.spent + (cost.unfinished ? Math.max(estimate, cost.unfinishedSoFar) : 0);
}

/**
 * Streams one Claude answer to `send`: text as it arrives, plus the app's
 * `searching` and `search_query` events. Carries on when a long run of searches
 * pauses. `cost` is updated in place so the caller can record it after an error.
 *
 * The limits hold for the whole request, not for each turn: `max_tokens` is shared
 * out below, and Anthropic itself counts earlier searches in a paused turn against
 * `max_uses`, so that must be sent unchanged. No turn starts once `budgetUsd` is spent.
 */
export async function streamClaude({
  params,
  signal,
  send,
  cost,
  budgetUsd,
}: {
  params: Omit<Anthropic.MessageCreateParamsStreaming, "stream">;
  signal: AbortSignal;
  send: (chunk: string) => void;
  cost: StreamCost;
  budgetUsd: number;
}): Promise<void> {
  const messages = [...params.messages];
  let tokensLeft = params.max_tokens;
  let searching = false;
  const setSearching = (active: boolean) => {
    if (searching === active) return;
    searching = active;
    send(`\ndata: {"type":"searching","active":${active}}\n`);
  };

  try {
    for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
      signal.throwIfAborted();
      const stream = await anthropic.messages
        .create({ ...params, max_tokens: tokensLeft, messages, stream: true }, { signal })
        .catch((err: unknown) => {
          // Claude may already be working on it. Any other failure here is not billed.
          cost.unfinished = signal.aborted;
          throw err;
        });
      cost.unfinished = true;
      const collector = new ResponseCollector();
      let query: string | null = null; // JSON of the search being written, if any

      for await (const event of stream) {
        collector.add(event);
        cost.unfinishedSoFar = costFromUsage(collector.usageSoFar());

        if (event.type === "content_block_start") {
          const block = event.content_block;
          if ((block?.type === "server_tool_use" || block?.type === "tool_use") && block.name === "web_search") {
            setSearching(true);
            query = "";
          } else if (block?.type === "text") {
            setSearching(false);
          }
        } else if (event.type === "content_block_delta") {
          if (event.delta.type === "text_delta") send(event.delta.text);
          else if (event.delta.type === "input_json_delta" && query !== null) query += event.delta.partial_json ?? "";
        } else if (event.type === "content_block_stop" && query !== null) {
          try {
            const parsed = JSON.parse(query) as { query?: string };
            if (parsed.query) send(`\ndata: ${JSON.stringify({ type: "search_query", query: parsed.query })}\n`);
          } catch {
            // Malformed query: nothing to show
          }
          query = null;
        }
      }

      // The SDK ends the loop quietly, without an error, when the signal aborts. The stop
      // reason comes with the final usage, so without it the cost is still unknown.
      if (collector.stopReason === null) {
        signal.throwIfAborted();
        throw new UnfinishedError("The answer stopped before it was finished. Please try again.");
      }
      cost.spent += costFromUsage(collector.usage);
      cost.unfinished = false;
      cost.unfinishedSoFar = 0;
      tokensLeft -= collector.usage.outputTokens;

      if (collector.stopReason === "refusal") throw new UnfinishedError("Claude declined that request. Try rewording it.");
      if (collector.stopReason === "max_tokens") throw new UnfinishedError(TOO_LONG);
      if (collector.stopReason !== "pause_turn") return;
      if (tokensLeft <= 0) throw new UnfinishedError(TOO_LONG);
      if (cost.spent >= budgetUsd) throw new UnfinishedError("The answer was cut off because it used up today's budget. Please try again tomorrow.");
      messages.push({ role: "assistant", content: collector.content() });
    }
    throw new Error("Still paused after continuing");
  } finally {
    // Otherwise the page's search spinner would never stop
    if (!signal.aborted) setSearching(false);
  }
}
