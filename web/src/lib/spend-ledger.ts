import "server-only";

/**
 * Daily Anthropic-spend ledger with circuit breaker.
 *
 * Caps blast radius of cost-spike abuse on the public web app. Per-IP rate
 * limiting (see rate-limit.ts) handles single-machine abuse; this layer
 * handles viral distribution and VPN-rotation by enforcing two ceilings:
 *
 *   - Global daily ceiling (DAILY_SPEND_CEILING_USD, default $5)
 *   - Per-IP daily ceiling (PER_IP_DAILY_CEILING_USD, default $1)
 *
 * Backed by Upstash Redis (the same instance used for rate limiting). When
 * Upstash isn't configured the ledger falls back to an in-process Map,
 * suitable for local dev only — production MUST set the Upstash env vars.
 *
 * Design choices:
 *   - Estimate-per-call cost (Anthropic doesn't surface dollar cost in the
 *     response). Constants below; tune if real usage drifts.
 *   - Check-then-record: check before processing, increment afterwards. A call
 *     that was cut off counts too, because it is billed. One that Anthropic
 *     refused to start does not.
 *   - Soft caps: bursty concurrent requests can both pass the check and
 *     both increment, briefly overshooting. Acceptable — the ceilings are
 *     blast-radius caps, not transactional hard limits.
 *   - On Upstash errors, count in memory: the site keeps working and the
 *     ceilings still hold on each instance. Same posture as rate-limit.ts.
 *     Spend that could not be saved goes along with the next write, and a
 *     stored total never replaces it or lowers the count.
 */

import { Redis } from "@upstash/redis";
import type { DiscoveryPhase } from "@/types";

// ─── Cost estimates (USD per call) ────────────────────────────────────────────
// Tune these if observed real usage drifts. They're conservative-ish —
// over-estimating shifts when the cap trips, but that's the safe direction.

const COST_FAST = 0.15; // up to 6 web searches
const COST_CHAT_NO_SEARCH = 0.05;
const COST_CHAT_BRAIN_DUMP = 0.10; // brain_dump now has web_search at max_uses 3
const COST_CHAT_RESEARCH = 0.50; // research phase fires up to 12 web searches

// ─── Upstash client (lazy, shared with rate-limit.ts pattern) ────────────────

let _redis: Redis | null | undefined;

function getRedis(): Redis | null {
  if (_redis !== undefined) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  _redis = url && token ? new Redis({ url, token }) : null;
  return _redis;
}

// ─── What this instance knows (all there is in dev and tests) ─────────────────

/** Highest total seen in Upstash, per key. A read can be behind, so this never goes down. */
const savedTotals = new Map<string, number>();
/** Spend from this instance that Upstash has not confirmed, per key. Counted on top of the total. */
const unsaved = new Map<string, number>();
/** The part of `unsaved` whose write failed. The next write takes it along. */
const toResend = new Map<string, number>();

function add(map: Map<string, number>, key: string, amount: number): void {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function sawTotal(key: string, raw: unknown): void {
  const total = Number(raw ?? 0);
  if (total > (savedTotals.get(key) ?? 0)) savedTotals.set(key, total);
}

function spendFor(key: string): number {
  return (savedTotals.get(key) ?? 0) + (unsaved.get(key) ?? 0);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Estimate the USD cost of a single API call, for checkSpend before the call.
 * Both routes record costFromUsage, and only
 * use the estimate for a call that was cut off before usage arrived.
 */
export function estimateCost(
  endpoint: "fast" | "chat",
  phase?: DiscoveryPhase
): number {
  if (endpoint === "fast") return COST_FAST;
  if (phase === "research") return COST_CHAT_RESEARCH;
  if (phase === "brain_dump") return COST_CHAT_BRAIN_DUMP;
  return COST_CHAT_NO_SEARCH;
}

/** Token and search counts for one Claude response. */
export interface CallUsage {
  inputTokens: number;
  outputTokens: number;
  webSearches: number;
}

/** USD cost of a finished Sonnet 5.6 call: $2/$10 per million tokens, $10 per 1,000 searches. */
export function costFromUsage(u: CallUsage): number {
  return (u.inputTokens * 2 + u.outputTokens * 10) / 1_000_000 + u.webSearches * 0.01;
}

export interface SpendCheck {
  allowed: boolean;
  reason?: "global_cap" | "per_ip_cap";
  globalSpendUsd: number;
  ipSpendUsd: number;
  globalCeilingUsd: number;
  ipCeilingUsd: number;
}

/**
 * Check whether a call costing approximately `estimatedCost` would push
 * either the global or per-IP daily counter over its ceiling. Does NOT
 * record — call recordSpend after a successful response.
 *
 * On Upstash error: checks the last known totals plus what this instance has
 * spent since.
 */
export async function checkSpend(
  ip: string,
  estimatedCost: number
): Promise<SpendCheck> {
  const globalCeilingUsd = readCeiling("DAILY_SPEND_CEILING_USD", 5);
  const ipCeilingUsd = readCeiling("PER_IP_DAILY_CEILING_USD", 1);

  const dateKey = todayKey();
  const globalKey = `proveit:spend:${dateKey}`;
  const ipKey = `proveit:spend:${dateKey}:ip:${ip}`;

  const redis = getRedis();

  try {
    if (redis) {
      const [globalRaw, ipRaw] = await Promise.all([
        redis.get<string | number | null>(globalKey),
        redis.get<string | number | null>(ipKey),
      ]);
      sawTotal(globalKey, globalRaw);
      sawTotal(ipKey, ipRaw);
    }
  } catch (err) {
    // Not zero: that would switch the ceilings off for as long as Upstash is down
    console.error("[spend-ledger] checkSpend Upstash error, using memory:", err);
  }
  const globalSpendUsd = spendFor(globalKey);
  const ipSpendUsd = spendFor(ipKey);

  if (globalSpendUsd + estimatedCost > globalCeilingUsd) {
    return {
      allowed: false,
      reason: "global_cap",
      globalSpendUsd,
      ipSpendUsd,
      globalCeilingUsd,
      ipCeilingUsd,
    };
  }
  if (ipSpendUsd + estimatedCost > ipCeilingUsd) {
    return {
      allowed: false,
      reason: "per_ip_cap",
      globalSpendUsd,
      ipSpendUsd,
      globalCeilingUsd,
      ipCeilingUsd,
    };
  }

  return {
    allowed: true,
    globalSpendUsd,
    ipSpendUsd,
    globalCeilingUsd,
    ipCeilingUsd,
  };
}

/**
 * Record what a call cost. Increments both the global and per-IP counters
 * and sets a 48h expiry so old days auto-clean.
 *
 * On Upstash error: logs, and keeps the amount in memory, so checkSpend still
 * sees it and the next write saves it.
 */
export async function recordSpend(ip: string, actualCost: number): Promise<void> {
  const dateKey = todayKey();
  const globalKey = `proveit:spend:${dateKey}`;
  const ipKey = `proveit:spend:${dateKey}:ip:${ip}`;

  await Promise.all([addSpend(globalKey, actualCost), addSpend(ipKey, actualCost)]);
}

async function addSpend(key: string, cost: number): Promise<void> {
  add(unsaved, key, cost); // before the write, so a check meanwhile sees it
  const redis = getRedis();
  if (!redis) return;

  const amount = cost + (toResend.get(key) ?? 0);
  toResend.delete(key);
  try {
    const total = Number(await redis.incrbyfloat(key, amount));
    if (!Number.isFinite(total)) throw new Error("Upstash did not return a total");
    add(unsaved, key, -amount);
    sawTotal(key, total);
  } catch (err) {
    console.error("[spend-ledger] recordSpend Upstash error, using memory:", err);
    add(toResend, key, amount);
    return;
  }
  try {
    await redis.expire(key, 48 * 3600);
  } catch (err) {
    // The spend is saved. Only the clean-up date is missing, and the next write sets it.
    console.error("[spend-ledger] could not set expiry:", err);
  }
}

/**
 * Reset all in-memory and Upstash-cached state. Tests only — do not call
 * in production. Note: only clears the cached Redis client and the
 * in-memory fallback; data already in Upstash persists.
 */
export function resetSpendStores(): void {
  savedTotals.clear();
  unsaved.clear();
  toResend.clear();
  _redis = undefined;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** 0 is a real ceiling: it stops all spending. Blank, negative or not a number means the default. */
function readCeiling(envVar: string, fallback: number): number {
  const raw = process.env[envVar]?.trim(); // Number(" ") is 0, which would shut the site
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function todayKey(): string {
  // YYYY-MM-DD in UTC. Daily granularity, global app, UTC is fine.
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
