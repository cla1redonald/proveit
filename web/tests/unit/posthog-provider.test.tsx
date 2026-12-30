import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const initSpy = vi.fn();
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
    capture: vi.fn(),
    captureException: vi.fn(),
    clear_opt_in_out_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    reset: vi.fn(),
    debug: vi.fn(),
  },
}));

/** A fresh page load: new modules, and only localStorage carried over. */
async function loadPage() {
  cleanup();
  vi.resetModules();
  const { default: PostHogProvider } = await import(
    "@/components/PostHogProvider"
  );
  render(
    <StrictMode>
      <PostHogProvider>
        <p>The page</p>
      </PostHogProvider>
    </StrictMode>
  );
  expect(screen.getByText("The page")).toBeTruthy();
}

describe("analytics on page load", () => {
  beforeEach(() => {
    initSpy.mockClear();
    localStore.clear();
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("starts again on the next page load after the visitor allowed it", async () => {
    await loadPage();
    expect(initSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Allow analytics" }));
    expect(initSpy).toHaveBeenCalledOnce();

    initSpy.mockClear();
    await loadPage();

    expect(initSpy).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Allow analytics" })).toBeNull();
  });

  it("stays off on the next page load after the visitor said no", async () => {
    await loadPage();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await loadPage();

    expect(initSpy).not.toHaveBeenCalled();
  });

  it("stays off until the visitor has chosen", async () => {
    await loadPage();
    await loadPage();

    expect(initSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Allow analytics" })).toBeTruthy();
  });
});
