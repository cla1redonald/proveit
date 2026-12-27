import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { anthropic } from "@/lib/anthropic";
import { ResponseCollector } from "@/lib/response-collector";
import { costFromUsage } from "@/lib/spend-ledger";

const MAX_CONTINUATIONS = 3;

/** Claude replied but did not finish. The message is written for the visitor. */
export class UnfinishedError extends Error {}

/** Running cost of one visitor request, kept up to date while it streams. */
export interface StreamCost {
  spent: number;
  /** True while a response is streaming: it is billed, but its usage only arrives at the end. */
  unfinished: boolean;
}

/**
 * Streams one Claude answer to `send`: text as it arrives, plus the app's
 * `searching` and `search_query` events. Carries on when a long run of searches
 * pauses. `cost` is updated in place so the caller can record it after an error.
 */
export async function streamClaude({
  params,
  signal,
  send,
  cost,
}: {
  params: Omit<Anthropic.MessageCreateParamsStreaming, "stream">;
  signal: AbortSignal;
  send: (chunk: string) => void;
  cost: StreamCost;
}): Promise<void> {
  const messages = [...params.messages];
  let searching = false;
  const setSearching = (active: boolean) => {
    if (searching === active) return;
    searching = active;
    send(`\ndata: {"type":"searching","active":${active}}\n`);
  };

  try {
    for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
      const stream = await anthropic.messages.create({ ...params, messages, stream: true }, { signal });
      cost.unfinished = true;
      const collector = new ResponseCollector();
      let query: string | null = null; // JSON of the search being written, if any

      for await (const event of stream) {
        collector.add(event);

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

      cost.spent += costFromUsage(collector.usage);
      cost.unfinished = false;

      if (collector.stopReason === "refusal") throw new UnfinishedError("Claude declined that request. Try rewording it.");
      if (collector.stopReason === "max_tokens") throw new UnfinishedError("The answer was cut off because it got too long. Please try again.");
      if (collector.stopReason !== "pause_turn") return;
      messages.push({ role: "assistant", content: collector.content() });
    }
    throw new Error("Still paused after continuing");
  } finally {
    // Otherwise the page's search spinner would never stop
    if (!signal.aborted) setSearching(false);
  }
}
