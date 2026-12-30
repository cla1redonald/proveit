import posthog from "posthog-js";

let initialised = false;

export const ANALYTICS_CONSENT_KEY = "proveit_analytics_consent";
export const ANALYTICS_CONSENT_EVENT = "proveit:analytics-consent";
export type AnalyticsConsent = "granted" | "denied";

/** A share address from its "?" on, which can hold the idea's name. */
const SHARE_QUERY = /(\/(?:share|api\/share-card)\/?)\?[\s\S]*/;

/**
 * Cut share addresses at the "?" in every text of an event, keys included
 * (heatmap data is keyed by page address). Everything after the "?" goes,
 * because nothing reliably marks where an address ends inside other text.
 */
function withoutShareDetails(value: unknown): unknown {
  if (typeof value === "string") return value.replace(SHARE_QUERY, "$1");
  if (Array.isArray(value)) return value.map(withoutShareDetails);
  // Plain objects only, so that the timestamp stays a Date.
  if (Object.prototype.toString.call(value) !== "[object Object]") return value;
  return Object.fromEntries(
    Object.entries(value as object).map(([key, entry]) => [
      withoutShareDetails(key),
      withoutShareDetails(entry),
    ])
  );
}

/** Read the browser-only analytics choice without touching localStorage on SSR. */
export function getAnalyticsConsent(): AnalyticsConsent | null {
  if (typeof window === "undefined") return null;

  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

function saveAnalyticsConsent(consent: AnalyticsConsent): void {
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, consent);
  } catch {
    // Storage can be blocked by browser privacy settings. Analytics remains off.
  }
}

function notifyConsentChange(): void {
  window.dispatchEvent(new Event(ANALYTICS_CONSENT_EVENT));
}

/**
 * Initialise PostHog client-side analytics. Idempotent — safe to call from
 * multiple component mounts. Skips if no project key is configured (e.g. local
 * dev without env vars set).
 */
export function initPostHog(): void {
  if (initialised) return;

  if (typeof window === "undefined" || getAnalyticsConsent() !== "granted") {
    return;
  }

  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;

  const host =
    process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";

  posthog.init(key, {
    api_host: host,
    capture_pageview: "history_change",
    capture_pageleave: true,
    autocapture: true,
    // Capture unhandled exceptions and Promise rejections on the client.
    // Stack traces only — no application state, no message content.
    // Story #42 / Epic #24 pre-launch error tracking.
    capture_exceptions: true,
    persistence: "localStorage+cookie",
    person_profiles: "identified_only",
    // Shared idea names never leave in an event. Feature flags are off because
    // before_send does not see their request, which carries the first address.
    // Session replay is off, whatever the PostHog project says: it records the
    // /share page's <head>, name included, and compresses it before before_send.
    before_send: (event) => withoutShareDetails(event) as typeof event,
    advanced_disable_feature_flags: true,
    disable_session_recording: true,
    loaded: (ph) => {
      if (process.env.NODE_ENV === "development") {
        ph.debug();
      }
    },
  });

  initialised = true;
}

/** Persist an opt-in decision and start analytics after the browser has consented. */
export function grantAnalyticsConsent(): void {
  if (typeof window === "undefined") return;

  saveAnalyticsConsent("granted");
  posthog.clear_opt_in_out_capturing();
  initPostHog();
  notifyConsentChange();
}

/** Persist an opt-out decision and stop any already-running PostHog session. */
export function revokeAnalyticsConsent(): void {
  if (typeof window === "undefined") return;

  saveAnalyticsConsent("denied");
  posthog.opt_out_capturing();
  if (initialised) {
    posthog.reset();
    initialised = false;
  }
  notifyConsentChange();
}

/**
 * Capture a named event. Quiet no-op if PostHog hasn't initialised yet
 * (e.g. SSR, or the user has blocked PostHog with an extension).
 */
export function captureEvent(
  event: string,
  properties?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return;
  if (!initialised) return;
  posthog.capture(event, properties);
}

/** Capture an exception only after the user has opted into analytics. */
export function captureException(
  error: unknown,
  properties?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return;
  if (!initialised) return;
  posthog.captureException(error, properties);
}

export { posthog };
