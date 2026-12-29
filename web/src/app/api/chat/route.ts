import "server-only";
import { after, NextRequest } from "next/server";
import { z } from "zod";
import { buildChatSystemPrompt } from "@/lib/prompts";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rate-limit";
import { SITE_MODEL } from "@/lib/models";
import { checkSpend, estimateCost, recordSpend } from "@/lib/spend-ledger";
import { UnfinishedError, costToRecord, streamClaude, type StreamCost } from "@/lib/stream-claude";
import { captureServerException } from "@/lib/posthog-server";

export const runtime = "nodejs";
export const maxDuration = 300;

function secondsUntilNextUtcDay(): number {
  const now = new Date();
  const next = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0, 0
  ));
  return Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000));
}

// Claude's own replies come back as history and can be long (a research summary
// especially), so they are shortened if need be, never refused.
const MessageSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: z.string().min(1).max(10_000) }),
  z.object({ role: z.literal("assistant"), content: z.string().min(1).transform((c) => c.slice(0, 60_000)) }),
]);
type ChatMessage = z.infer<typeof MessageSchema>;

const MAX_HISTORY_MESSAGES = 48;
const MAX_HISTORY_CHARS = 120_000; // roughly 30k tokens, so about $0.06 of input

/** The newest messages that fit, shaped so that Claude accepts them. */
function prepareHistory(messages: ChatMessage[], phase: string): ChatMessage[] {
  const kept: ChatMessage[] = [];
  let chars = 0;
  for (const m of messages.slice(-MAX_HISTORY_MESSAGES).reverse()) {
    chars += m.content.length;
    if (kept.length > 0 && chars > MAX_HISTORY_CHARS) break;
    kept.unshift(m);
  }
  // Claude rejects a conversation that ends on an assistant message (400).
  // The app starts research straight after Claude's own "I'll research this now".
  if (kept[kept.length - 1].role === "assistant") {
    kept.push({
      role: "user",
      content: phase === "research" ? "Go ahead and run the research now." : "Please continue.",
    });
  }
  // ...and trimming can leave an assistant message at the front.
  while (kept[0].role === "assistant") kept.shift();
  return kept;
}

const ChatRequestSchema = z.object({
  sessionId: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9_-]+$/, "Invalid session ID"),
  messages: z.array(MessageSchema).min(1).max(200),
  phase: z.enum([
    "brain_dump",
    "discovery",
    "research",
    "findings",
    "complete",
  ]),
  scores: z.object({
    desirability: z.number().min(1).max(10).nullable(),
    viability: z.number().min(1).max(10).nullable(),
    feasibility: z.number().min(1).max(10).nullable(),
  }),
});

export async function POST(req: NextRequest) {
  // 0. Rate limiting — checked before any parsing to fail fast
  const ip = getClientIp(req);
  const { limit, windowMs } = RATE_LIMITS.chat;
  const rateLimit = await checkRateLimit(ip, "chat", limit, windowMs);
  if (!rateLimit.allowed) {
    const retryAfterSec = Math.ceil((rateLimit.resetAt - Date.now()) / 1000);
    return new Response(
      JSON.stringify({ error: "Too many requests. Please wait before trying again." }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": String(retryAfterSec),
          "X-RateLimit-Limit": String(limit),
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(Math.ceil(rateLimit.resetAt / 1000)),
        },
      }
    );
  }

  // 1. Parse and validate request body
  // (we need `phase` from the body to estimate cost accurately, so the
  // spend-ledger check happens AFTER parse for /api/chat, unlike /api/fast
  // where the cost is the same regardless of body content)
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid input";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { messages, phase, scores } = parsed.data;

  // 1b. Daily-spend circuit breaker — caps blast radius of cost-spike abuse.
  // Cost depends on phase (research is the expensive one due to web search).
  const chatCost = estimateCost("chat", phase);
  const spend = await checkSpend(ip, chatCost);
  if (!spend.allowed) {
    const retryAfter = secondsUntilNextUtcDay();
    const reasonCopy = spend.reason === "global_cap"
      ? "ProveIt is at capacity for today. The site is a portfolio piece — daily AI spend is deliberately capped. Try again tomorrow, or fall back to the Fast Check on the home page."
      : "You've used today's free Full Validation budget for this connection. Try again tomorrow, or use the Fast Check.";
    return new Response(
      JSON.stringify({ error: reasonCopy, reason: spend.reason }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  // 2. Keep the newest history that fits (system prompt is separate)
  const history = prepareHistory(messages, phase);

  // 3. Build system prompt with current phase and scores
  const systemPrompt = buildChatSystemPrompt(phase, scores);

  // 4. Web search tool: enabled for research phase (heavy — up to 12 uses) AND
  // for brain_dump phase with a small budget (up to 3 uses) so the model can
  // fetch any URLs the user pastes during Phase 0 Intake. Other phases get no
  // tools — discovery and findings are conversation-only.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tools: any[] | undefined =
    phase === "research"
      ? [{ type: "web_search_20250305", name: "web_search", max_uses: 12 }]
      : phase === "brain_dump"
        ? [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }]
        : undefined;

  const encoder = new TextEncoder();

  // If the visitor leaves, the response is over before the cost is saved. Without this
  // the server may stop the function first.
  let spendSaved = () => {};
  const saving = new Promise<void>((resolve) => { spendSaved = resolve; });
  after(() => saving);

  // Application-level timeout, inside Vercel's 300s limit. Research runs up to
  // 12 searches and needs minutes; everything else should answer well within 90s.
  let visitorLeft = false;
  const abortController = new AbortController();
  const timeoutId = setTimeout(
    () => abortController.abort(),
    phase === "research" ? 280_000 : 90_000
  );

  const stream = new ReadableStream({
    // The visitor pressed Stop or left: stop paying for the answer.
    cancel() {
      visitorLeft = true;
      abortController.abort();
    },
    async start(controller) {
      const cost: StreamCost = { spent: 0, unfinished: false, unfinishedSoFar: 0 };

      try {
        await streamClaude({
          params: {
            model: SITE_MODEL,
            // Thinking counts towards this limit too
            max_tokens: phase === "research" ? 32_000 : 16_000,
            output_config: { effort: "medium" },
            system: systemPrompt,
            messages: history,
            tools,
          },
          signal: abortController.signal,
          send: (chunk) => controller.enqueue(encoder.encode(chunk)),
          cost,
          budgetUsd: Math.min(
            spend.globalCeilingUsd - spend.globalSpendUsd,
            spend.ipCeilingUsd - spend.ipSpendUsd
          ),
        });

        // Emit done event
        controller.enqueue(encoder.encode('\ndata: {"type":"done"}\n'));
      } catch (err) {
        if (visitorLeft) return; // nobody to tell; `finally` still records the cost

        const anthropicErr = err as {
          status?: number;
          error?: { type?: string };
          message?: string;
          name?: string;
        };

        if (err instanceof UnfinishedError) {
          controller.enqueue(
            encoder.encode(`\ndata: ${JSON.stringify({ type: "error", message: err.message })}\n`)
          );
        } else if (anthropicErr.name === "AbortError" || abortController.signal.aborted) {
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"Response timed out. Your conversation is saved — try sending your message again."}\n'
            )
          );
        } else if (
          anthropicErr.status === 400 &&
          typeof anthropicErr.message === "string" &&
          anthropicErr.message.includes("context_window_exceeded")
        ) {
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"Conversation too long. Please start a new session."}\n'
            )
          );
        } else if (anthropicErr.status === 401) {
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"Service configuration error. Contact support."}\n'
            )
          );
        } else if (anthropicErr.status === 429) {
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"Rate limit reached. Please wait a moment and try again."}\n'
            )
          );
        } else if (anthropicErr.status === 529) {
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"AI service is under high load. Please try again in a few seconds."}\n'
            )
          );
        } else {
          console.error("[/api/chat] Anthropic error:", err);
          // Unexpected — forward to PostHog so the maintainer sees it. Send
          // only route metadata and Anthropic's own status/error type. The
          // user's idea text and chat content are NOT included.
          await captureServerException(err, {
            route: "/api/chat",
            anthropic_status: anthropicErr.status,
            anthropic_error_type: anthropicErr.error?.type,
            anthropic_error_name: anthropicErr.name,
          });
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"Something went wrong. Please try again."}\n'
            )
          );
        }
      } finally {
        clearTimeout(timeoutId);
        // Before close, and for failed and stopped calls too: those are billed.
        const total = costToRecord(cost, chatCost);
        if (total > 0) await recordSpend(ip, total);
        spendSaved();
        try {
          controller.close();
        } catch {
          // The visitor already left, so the stream is closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      // text/event-stream signals to CDNs/proxies (including Vercel edge) that
      // this is a streaming response and should not be buffered or transformed.
      // The body is not strict SSE — the client uses a manual stream reader,
      // not EventSource — but the Content-Type prevents intermediaries from
      // breaking the stream.
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
