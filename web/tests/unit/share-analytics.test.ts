import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const initSpy = vi.fn();
const captureSpy = vi.fn();
const captureServerExceptionSpy = vi.fn();
const localStore = new Map<string, string>();

Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => localStore.get(key) ?? null,
    setItem: (key: string, value: string) => localStore.set(key, value),
    removeItem: (key: string) => localStore.delete(key),
    clear: () => localStore.clear(),
  },
});

vi.mock("posthog-js", () => ({
  default: {
    init: (...args: unknown[]) => initSpy(...args),
    capture: (...args: unknown[]) => captureSpy(...args),
    captureException: vi.fn(),
    clear_opt_in_out_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    reset: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("@/lib/posthog-server", () => ({
  captureServerException: (...args: unknown[]) =>
    captureServerExceptionSpy(...args),
}));

beforeEach(() => {
  initSpy.mockClear();
  captureSpy.mockClear();
  captureServerExceptionSpy.mockClear();
  localStore.clear();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com");
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function initOptions(): Promise<Record<string, unknown>> {
  const { grantAnalyticsConsent } = await import("@/lib/posthog");
  grantAnalyticsConsent();
  expect(initSpy).toHaveBeenCalledOnce();
  return initSpy.mock.calls[0][1] as Record<string, unknown>;
}

interface Event {
  uuid: string;
  event: string;
  properties: Record<string, unknown>;
  [key: string]: unknown;
}

/** Pass an event through before_send, the way posthog-js does. */
async function send(event: Event): Promise<Event> {
  const { before_send } = await initOptions();
  const hooks = [before_send].flat();
  let result: Event = event;
  for (const hook of hooks) {
    expect(hook).toBeTypeOf("function");
    result = (hook as (e: Event) => Event)(result);
  }
  expect(result).toBeTruthy();
  return result;
}

const event = (properties: Record<string, unknown>): Event => ({
  uuid: "0190-test",
  event: "$pageview",
  properties,
});

const QUERY = "?d=7&v=5.5&f=6&name=Copper%20Desk";

describe("analytics and shared cards", () => {
  it("pin: analytics keeps its settings and starts only after consent", async () => {
    const { initPostHog, grantAnalyticsConsent } = await import(
      "@/lib/posthog"
    );
    initPostHog();
    expect(initSpy).not.toHaveBeenCalled();

    grantAnalyticsConsent();
    expect(initSpy).toHaveBeenCalledOnce();
    expect(initSpy).toHaveBeenCalledWith(
      "phc_test_key",
      expect.objectContaining({
        api_host: "https://eu.i.posthog.com",
        capture_pageview: "history_change",
        capture_pageleave: true,
        autocapture: true,
        capture_exceptions: true,
        persistence: "localStorage+cookie",
        person_profiles: "identified_only",
      })
    );
  });

  it("AC13: turns PostHog's feature flags off", async () => {
    const options = await initOptions();

    expect(options.advanced_disable_feature_flags).toBe(true);
    expect(options.advanced_disable_flags).not.toBe(true);
  });

  it("AC13: cuts share addresses at the ? in every text value, however deep", async () => {
    const timestamp = new Date("2026-12-30T10:00:00Z");
    const sent = await send({
      uuid: "0190-test",
      event: "$pageview",
      timestamp,
      properties: {
        $current_url: `https://proveit.tools/share${QUERY}`,
        $referrer: `http://localhost:3000/share${QUERY}`,
        $pathname: "/share",
        src: `/api/share-card${QUERY}`,
        $elements: [
          { attr__src: `https://proveit.tools/api/share-card${QUERY}` },
          { deeper: { list: [[`/share${QUERY}`]] } },
        ],
        count: 3,
        flag: false,
        nothing: null,
      },
      $set: { last_url: `https://proveit.tools/share${QUERY}` },
      $set_once: {
        $initial_current_url: `https://proveit.tools/share${QUERY}`,
      },
    });

    expect(sent.uuid).toBe("0190-test");
    expect(sent.event).toBe("$pageview");
    expect(sent.timestamp).toEqual(timestamp);
    expect(sent.properties).toEqual({
      $current_url: "https://proveit.tools/share",
      $referrer: "http://localhost:3000/share",
      $pathname: "/share",
      src: "/api/share-card",
      $elements: [
        { attr__src: "https://proveit.tools/api/share-card" },
        { deeper: { list: [["/share"]] } },
      ],
      count: 3,
      flag: false,
      nothing: null,
    });
    expect(sent.$set).toEqual({ last_url: "https://proveit.tools/share" });
    expect(sent.$set_once).toEqual({
      $initial_current_url: "https://proveit.tools/share",
    });
  });

  it("AC13: cuts an address whose name holds unencoded punctuation", async () => {
    const query = "?d=7&v=5.5&f=6&name=Copper%20(beta)'s!*~%20Desk";
    const sent = await send(
      event({
        $current_url: `https://proveit.tools/share${query}`,
        src: `/api/share-card${query}`,
      })
    );

    expect(sent.properties).toEqual({
      $current_url: "https://proveit.tools/share",
      src: "/api/share-card",
    });
  });

  it("AC13: cleans every share address inside one text value", async () => {
    const sent = await send(
      event({
        $elements_chain:
          'a:href="/share?d=7&name=Copper"b:href="/share?d=7&name=Silver"' +
          'img:src="/api/share-card?d=7&name=Walnut"',
        $elements_chain_quoted:
          'a:href="/share?d=7&name=Bob\'s%20(old)%20Lantern"',
        message:
          "Failed: https://proveit.tools/api/share-card?name=Maple then https://proveit.tools/share?name=Cedar",
      })
    );

    const text = JSON.stringify(sent);
    for (const name of [
      "Copper",
      "Silver",
      "Walnut",
      "Lantern",
      "Maple",
      "Cedar",
    ]) {
      expect(text).not.toContain(name);
    }
    expect(sent.properties.$elements_chain).toContain('a:href="/share');
    expect(sent.properties.message).toContain("Failed:");
  });

  it("AC13: leaves other addresses and text as they are", async () => {
    const properties = {
      $current_url: "https://proveit.tools/validate?tab=2&name=x",
      $referrer: "https://www.google.com/search?q=share",
      other: "https://www.linkedin.com/sharing/share-offsite/?url=abc",
      bare: "https://proveit.tools/share",
      message: "Could you share? Yes.",
    };
    const sent = await send(event({ ...properties }));

    expect(sent.properties).toEqual(properties);
  });
});

describe("server error reports", () => {
  async function reportedPath(path: string): Promise<unknown> {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const { onRequestError } = await import("../../instrumentation");
    await onRequestError(
      new Error("boom"),
      { path, method: "GET", headers: {} },
      { routerKind: "App Router", routePath: "/share", routeType: "render" }
    );
    expect(captureServerExceptionSpy).toHaveBeenCalledOnce();
    const properties = captureServerExceptionSpy.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(JSON.stringify(properties)).not.toContain("Copper");
    return properties.request_path;
  }

  it.each([
    [`/share${QUERY}`, "/share"],
    [`/api/share-card${QUERY}`, "/api/share-card"],
    ["/share?name=Copper%20(beta)?Copper", "/share"],
    ["/validate?from=home", "/validate"],
    ["/api/chat", "/api/chat"],
  ])("AC15: reports the path of %s as %s", async (path, expected) => {
    expect(await reportedPath(path)).toBe(expected);
  });
});
