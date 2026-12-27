/** A failed research run must leave a way forward, not a locked session. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ChatInterface from "@/components/validate/ChatInterface";
import type { ValidationSession } from "@/types";

vi.mock("@/lib/posthog", () => ({ captureEvent: vi.fn() }));

const session: ValidationSession = {
  id: "s1",
  ideaSummary: "Invoice reminders",
  phase: "research",
  messages: [
    { id: "1", role: "user", content: "Invoice reminders", timestamp: 1 },
    { id: "2", role: "assistant", content: "I'm going to research this now.", timestamp: 2 },
  ],
  scores: { desirability: null, viability: null, feasibility: null },
  killSignals: [],
  researchComplete: false,
  createdAt: 1,
  updatedAt: 1,
};

const stored = () => JSON.parse(localStorage.getItem("proveit_session")!).session as ValidationSession;

describe("ChatInterface research", () => {
  beforeEach(() => {
    localStorage.setItem("proveit_session", JSON.stringify({ version: 1, session }));
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("can be run again after it fails, and drops the half-finished answer", async () => {
    const replies = [
      'Half an ans\ndata: {"type":"error","message":"Something went wrong. Please try again."}\n',
      'Three rivals found.\ndata: {"type":"done"}\n',
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(replies.shift())));

    render(<ChatInterface />);
    fireEvent.click(await screen.findByRole("button", { name: /resume session/i }));
    fireEvent.click(await screen.findByRole("button", { name: /run research/i }));

    await screen.findByText(/something went wrong/i);
    expect(stored().messages).toHaveLength(2);

    fireEvent.click(await screen.findByRole("button", { name: /run research/i }));
    await waitFor(() => expect(stored().phase).toBe("findings"));
    expect(stored().messages[2].content).toContain("Three rivals found.");
    expect(screen.queryByRole("button", { name: /run research/i })).toBeNull();
    expect(screen.getByRole("textbox")).toBeEnabled();
  });

  it("drops the answer when stopped just before it finishes", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('Half an answer.\ndata: {"type":"phase_change","phase":"findings"}\n'));
          init.signal!.addEventListener("abort", () => c.error(new DOMException("stopped", "AbortError")));
        },
      })
    )));
    render(<ChatInterface />);
    fireEvent.click(await screen.findByRole("button", { name: /resume session/i }));
    fireEvent.click(await screen.findByRole("button", { name: /run research/i }));
    await screen.findByText(/half an answer/i);
    fireEvent.click(screen.getByRole("button", { name: /stop/i }));

    await screen.findByRole("button", { name: /run research/i });
    expect(stored().messages).toHaveLength(2);
    expect(stored().phase).toBe("research");
  });
});
