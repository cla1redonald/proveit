import "server-only";
import { after, NextRequest } from "next/server";
import { z } from "zod";
import { SITE_MODEL } from "@/lib/models";
import { buildFastCheckPrompt } from "@/lib/prompts";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rate-limit";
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

const FastCheckSchema = z.object({
  idea: z
    .string()
    .trim()
    .min(10, "Tell us a bit more about the idea")
    .max(2000, "Please keep your idea under 2000 characters"),
});

export async function POST(req: NextRequest) {
  // 0. Rate limiting — checked before any parsing to fail fast
  const ip = getClientIp(req);
  const { limit, windowMs } = RATE_LIMITS.fast;
  const rateLimit = await checkRateLimit(ip, "fast", limit, windowMs);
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

  // 0b. Daily-spend circuit breaker — caps blast radius of cost-spike abuse
  const fastCost = estimateCost("fast");
  const spend = await checkSpend(ip, fastCost);
  if (!spend.allowed) {
    const retryAfter = secondsUntilNextUtcDay();
    const reasonCopy = spend.reason === "global_cap"
      ? "ProveIt is at capacity for today. The site is a portfolio piece — daily AI spend is deliberately capped. Try again tomorrow, or paste your idea into ChatGPT/Claude in the meantime."
      : "You've used today's free Fast Check budget for this connection. Try again tomorrow.";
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

  // 1. Parse and validate request body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const parsed = FastCheckSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid input";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { idea } = parsed.data;
  const encoder = new TextEncoder();

  // If the visitor leaves, the response is over before the cost is saved. Without this
  // the server may stop the function first.
  let spendSaved = () => {};
  const saving = new Promise<void>((resolve) => { spendSaved = resolve; });
  after(() => saving);

  let visitorLeft = false;
  const abortController = new AbortController();

  const stream = new ReadableStream({
    // The visitor left: stop paying for the answer.
    cancel() {
      visitorLeft = true;
      abortController.abort();
    },
    async start(controller) {
      // Inside Vercel's 300s limit: several searches, then the three verdicts.
      const timeoutId = setTimeout(() => abortController.abort(), 200_000);
      const cost: StreamCost = { spent: 0, unfinished: false, unfinishedSoFar: 0 };

      try {
        await streamClaude({
          params: {
            model: SITE_MODEL,
            max_tokens: 16_000,
            output_config: { effort: "low" },
            system: buildFastCheckPrompt(),
            messages: [{ role: "user", content: idea }],
            tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 6 }],
          },
          signal: abortController.signal,
          send: (chunk) => controller.enqueue(encoder.encode(chunk)),
          cost,
          budgetUsd: Math.min(
            spend.globalCeilingUsd - spend.globalSpendUsd,
            spend.ipCeilingUsd - spend.ipSpendUsd
          ),
        });

        // Emit done event for consistency with /api/chat streaming protocol
        controller.enqueue(encoder.encode('\ndata: {"type":"done"}\n'));
      } catch (err) {
        if (visitorLeft) return; // nobody to tell; `finally` still records the cost

        const anthropicErr = err as {
          status?: number;
          error?: { type?: string };
          name?: string;
        };

        if (err instanceof UnfinishedError) {
          controller.enqueue(
            encoder.encode(`\ndata: ${JSON.stringify({ type: "error", message: err.message })}\n`)
          );
        } else if (anthropicErr.name === "AbortError" || abortController.signal.aborted) {
          controller.enqueue(
            encoder.encode(
              '\ndata: {"type":"error","message":"Response timed out. Please try again."}\n'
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
          console.error("[/api/fast] Anthropic error:", err);
          // Unexpected — forward to PostHog. Route metadata + Anthropic
          // status only; the user's idea content is NOT included.
          await captureServerException(err, {
            route: "/api/fast",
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
        // Before close, and for failed calls too: those are billed.
        const total = costToRecord(cost, fastCost);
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
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
