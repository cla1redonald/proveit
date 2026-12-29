import type Anthropic from "@anthropic-ai/sdk";
import type { CallUsage } from "@/lib/spend-ledger";

type Block = Record<string, unknown> & { type: string };

/**
 * Rebuilds one streamed Claude response from its events: the content (needed to
 * continue after a `pause_turn`), the stop reason and the usage.
 */
export class ResponseCollector {
  stopReason: string | null = null;
  usage: CallUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
  private blocks: Block[] = [];
  private json: string[] = [];

  add(event: Anthropic.RawMessageStreamEvent): void {
    switch (event.type) {
      case "message_start":
        this.readUsage(event.message?.usage);
        break;
      case "content_block_start":
        this.blocks[event.index] = { ...event.content_block } as unknown as Block;
        this.json[event.index] = "";
        break;
      case "content_block_delta": {
        const block = this.blocks[event.index];
        if (!block) break;
        const { delta } = event;
        if (delta.type === "text_delta") {
          block.text = String(block.text ?? "") + delta.text;
        } else if (delta.type === "input_json_delta") {
          this.json[event.index] += delta.partial_json ?? "";
        } else if (delta.type === "thinking_delta") {
          block.thinking = String(block.thinking ?? "") + delta.thinking;
        } else if (delta.type === "signature_delta") {
          // Claude checks this when a paused answer is sent back, so keep it exact
          block.signature = delta.signature;
        } else if (delta.type === "citations_delta") {
          block.citations = [...((block.citations as unknown[] | null) ?? []), delta.citation];
        }
        break;
      }
      case "content_block_stop":
        if (this.json[event.index]) {
          try {
            this.blocks[event.index].input = JSON.parse(this.json[event.index]);
          } catch {
            // Malformed tool input: keep the empty input the block started with
          }
        }
        break;
      case "message_delta":
        this.stopReason = event.delta?.stop_reason ?? this.stopReason;
        this.readUsage(event.usage);
        break;
    }
  }

  /**
   * What an unfinished response has used at the least. Claude only reports output and
   * searches at the end, so until then they are worked out from what has arrived.
   */
  usageSoFar(): CallUsage {
    let chars = 0;
    let searches = 0;
    this.blocks.forEach((b, i) => {
      chars += String(b.text ?? "").length + String(b.thinking ?? "").length + this.json[i].length;
      if (b.type === "server_tool_use" && b.name === "web_search") searches++;
    });
    return {
      inputTokens: this.usage.inputTokens,
      outputTokens: Math.max(this.usage.outputTokens, Math.ceil(chars / 3)),
      webSearches: Math.max(this.usage.webSearches, searches),
    };
  }

  /** The response as message content. The API refuses empty text blocks, so they are left out. */
  content(): Anthropic.ContentBlockParam[] {
    return this.blocks.filter((b) => b && !(b.type === "text" && !b.text)) as unknown as Anthropic.ContentBlockParam[];
  }

  // Counts are running totals, so the latest one wins.
  private readUsage(u: Partial<Anthropic.MessageDeltaUsage> | Anthropic.Usage | undefined): void {
    if (!u) return;
    this.usage = {
      inputTokens: u.input_tokens ?? this.usage.inputTokens,
      outputTokens: u.output_tokens ?? this.usage.outputTokens,
      webSearches: u.server_tool_use?.web_search_requests ?? this.usage.webSearches,
    };
  }
}
