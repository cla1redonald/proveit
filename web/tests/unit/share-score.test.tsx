/** The share panel in the results of a Full Validation. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import ChatInterface from "@/components/validate/ChatInterface";
import { captureEvent } from "@/lib/posthog";
import type { DiscoveryPhase, ValidationSession } from "@/types";

vi.mock("@/lib/posthog", () => ({ captureEvent: vi.fn() }));

const SCORES = { desirability: 7, viability: 5.5, feasibility: 6 };
const HINT = "Shown on the card, without emoji. Anyone with the link can see it.";
const COPY_FAILED = "Couldn't copy the link. Copy it from here:";
const SHARE_LINK = /https:\/\/proveit\.tools\/share\?\S+/;
/** Stands for the address the app is running at, to resolve relative ones. */
const APP = "http://app.invalid";

function sessionWith(phase: DiscoveryPhase, scores: unknown): ValidationSession {
  return {
    id: "s1",
    ideaSummary: "Invoice reminders",
    phase,
    messages: [
      { id: "1", role: "user", content: "Invoice reminders", timestamp: 1 },
      { id: "2", role: "assistant", content: "Here is what I found.", timestamp: 2 },
    ],
    scores: scores as ValidationSession["scores"],
    killSignals: [],
    researchComplete: phase === "findings" || phase === "complete",
    createdAt: 1,
    updatedAt: 1,
  };
}

const storedRaw = () => localStorage.getItem("proveit_session")!;

/** What the app asks for when a test presses DOWNLOAD IMAGE or sends a message. */
let chatReply = "";
let objectUrls: Map<string, Blob>;
/** Every link the page follows, whether pressed by the user or by the code. */
let followed: { href: string; download: string | null }[];

const record = (a: HTMLAnchorElement) =>
  followed.push({ href: a.getAttribute("href") ?? "", download: a.getAttribute("download") });

function onWindowClick(event: MouseEvent) {
  const a = (event.target as Element).closest?.("a");
  if (!a) return;
  record(a);
  event.preventDefault(); // jsdom cannot navigate
}

/** Open the results of a saved session. A "complete" one is reached by a reply. */
async function openResults(phase: DiscoveryPhase, scores: unknown = SCORES) {
  const start = phase === "complete" ? "findings" : phase;
  localStorage.setItem(
    "proveit_session",
    JSON.stringify({ version: 1, session: sessionWith(start, scores) })
  );
  render(<ChatInterface />);
  fireEvent.click(await screen.findByRole("button", { name: /resume session/i }));
  if (phase === "complete") {
    chatReply = 'All done.\ndata: {"type":"phase_change","phase":"complete"}\n';
    fireEvent.change(screen.getByRole("textbox", { name: /type your answer/i }), {
      target: { value: "Thanks" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    await waitFor(() => expect(JSON.parse(storedRaw()).session.phase).toBe("complete"));
    await screen.findByText(/all done/i);
  }
}

const shareButtons = () => screen.queryAllByRole("button", { name: /^share your score$/i });

async function openPanel(phase: DiscoveryPhase = "findings") {
  await openResults(phase);
  const toggle = screen.getByRole("button", { name: /^share your score$/i });
  fireEvent.click(toggle);
  await screen.findByLabelText("Idea name (optional)");
  return toggle;
}

const nameField = () => screen.getByLabelText("Idea name (optional)") as HTMLInputElement;

/** Type in the field and stay in it. */
function typeName(name: string) {
  act(() => nameField().focus());
  fireEvent.change(nameField(), { target: { value: name } });
}

function leaveField() {
  act(() => nameField().blur());
}

function cardImage(): HTMLImageElement {
  const images = Array.from(document.querySelectorAll("img")).filter((img) =>
    img.getAttribute("src")?.includes("/api/share-card")
  );
  expect(images).toHaveLength(1);
  return images[0];
}

/** Check a card address is the app's own, and return its details. */
function cardDetails(address: string) {
  const url = new URL(address, APP);
  expect([APP, window.location.origin]).toContain(url.origin);
  expect(url.pathname).toBe("/api/share-card");
  return Object.fromEntries(url.searchParams);
}

function shareLinkDetails(link: string) {
  expect(link.startsWith("https://proveit.tools/share?")).toBe(true);
  return Object.fromEntries(new URL(link).searchParams);
}

const details = (name?: string) => ({
  d: "7",
  v: "5.5",
  f: "6",
  ...(name ? { name } : {}),
});

const linkedIn = () => screen.getByRole("link", { name: /^share on linkedin$/i });
const onX = () => screen.getByRole("link", { name: /^share on x$/i });
const copyButton = () => screen.getByRole("button", { name: /^(copy link|link copied)$/i });
const downloadControl = () =>
  screen.queryByRole("button", { name: /^download image$/i }) ??
  screen.getByRole("link", { name: /^download image$/i });

const param = (link: HTMLElement, key: string) =>
  new URL(link.getAttribute("href")!).searchParams.get(key)!;

/** The share links written out as page text. */
function shownLinks(): { link: string; element: Element }[] {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const found: { link: string; element: Element }[] = [];
  while (walker.nextNode()) {
    const match = walker.currentNode.textContent!.match(SHARE_LINK);
    if (match) found.push({ link: match[0], element: walker.currentNode.parentElement! });
  }
  return found;
}

function setClipboard(clipboard: unknown) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
}

function readText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") return blob.text();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob);
  });
}

/** Press DOWNLOAD IMAGE and return the file name and the card that was saved. */
async function download() {
  followed = [];
  fireEvent.click(downloadControl());
  await waitFor(() => expect(followed).toHaveLength(1));
  const { href, download: filename } = followed[0];
  // Either the card's address itself, or a copy of what was fetched from it
  const address = href.startsWith("blob:") ? await readText(objectUrls.get(href)!) : href;
  return { filename, card: cardDetails(address) };
}

const scoreShared = () =>
  vi.mocked(captureEvent).mock.calls.filter(([event]) => event === "score_shared");

beforeEach(() => {
  vi.mocked(captureEvent).mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  chatReply = "";
  followed = [];
  objectUrls = new Map();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const address = input instanceof Request ? input.url : String(input);
      if (address.includes("/api/share-card")) {
        // the "picture" is its own address, so a test can tell which was saved
        return new Response(address, { headers: { "content-type": "image/png" } });
      }
      return new Response(chatReply);
    })
  );
  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    const url = `blob:test/${objectUrls.size}`;
    objectUrls.set(url, blob as Blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    record(this);
  });
  window.addEventListener("click", onWindowClick);
  setClipboard({ writeText: vi.fn(async () => {}) });
});

afterEach(() => {
  cleanup();
  window.removeEventListener("click", onWindowClick);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("results without sharing", () => {
  it.each(["findings", "complete"] as const)(
    "pin: a %s session offers the summary download",
    async (phase) => {
      await openResults(phase);
      expect(screen.getAllByRole("button", { name: /download summary/i })).toHaveLength(1);
      expect(screen.getAllByText("CONFIDENCE SCORES")).toHaveLength(2);
    }
  );

  it.each(["brain_dump", "discovery", "research"] as const)(
    "pin: a %s session offers no summary download",
    async (phase) => {
      await openResults(phase);
      expect(screen.queryByRole("button", { name: /download summary/i })).toBeNull();
    }
  );
});

describe("SHARE YOUR SCORE button", () => {
  it.each([
    ["findings", SCORES],
    ["complete", SCORES],
    ["findings", { desirability: 1, viability: 10, feasibility: 9.9 }],
  ] as const)("AC7: there is one button in the %s phase with scores %o", async (phase, scores) => {
    await openResults(phase, scores);
    expect(shareButtons()).toHaveLength(1);
  });

  it.each(["brain_dump", "discovery", "research"] as const)(
    "AC7: there is no button in the %s phase",
    async (phase) => {
      await openResults("findings");
      expect(shareButtons()).toHaveLength(1);
      cleanup();

      await openResults(phase);
      expect(shareButtons()).toHaveLength(0);
    }
  );

  it.each([
    ["no desirability", { ...SCORES, desirability: null }],
    ["no viability", { ...SCORES, viability: null }],
    ["no feasibility", { ...SCORES, feasibility: null }],
    ["a score left out", { desirability: 7, viability: 5.5 }],
    ["a score of 0", { ...SCORES, desirability: 0 }],
    ["a score below 1", { ...SCORES, viability: 0.9 }],
    ["a score above 10", { ...SCORES, feasibility: 11 }],
    ["two decimal places", { ...SCORES, viability: 7.25 }],
    ["a word", { ...SCORES, feasibility: "high" }],
  ])("AC7: there is no button with %s", async (_label, scores) => {
    for (const phase of ["findings", "complete"] as const) {
      await openResults(phase);
      expect(shareButtons()).toHaveLength(1);
      cleanup();

      await openResults(phase, scores);
      expect(shareButtons()).toHaveLength(0);
      cleanup();
    }
  });
});

describe("share panel", () => {
  it.each(["findings", "complete"] as const)(
    "AC8: pressing the button in the %s phase opens the panel, and again closes it",
    async (phase) => {
      await openResults(phase);
      expect(screen.queryByLabelText("Idea name (optional)")).toBeNull();
      const toggle = screen.getByRole("button", { name: /^share your score$/i });

      fireEvent.click(toggle);

      expect(nameField().value).toBe("");
      expect(nameField()).not.toHaveAttribute("maxlength");
      expect(screen.getByText(HINT)).toBeInTheDocument();
      expect(cardDetails(cardImage().getAttribute("src")!)).toEqual(details());
      expect(linkedIn()).toBeInTheDocument();
      expect(onX()).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^copy link$/i })).toBeInTheDocument();
      expect(downloadControl()).toBeInTheDocument();

      fireEvent.click(toggle);
      expect(screen.queryByLabelText("Idea name (optional)")).toBeNull();
      expect(screen.queryByRole("link", { name: /share on linkedin/i })).toBeNull();
    }
  );

  it("AC8: the card shows a typed name once the field is left, the links at once", async () => {
    await openPanel();

    typeName("Copper Desk");
    expect(cardDetails(cardImage().getAttribute("src")!)).toEqual(details());
    expect(shareLinkDetails(param(linkedIn(), "url"))).toEqual(details("Copper Desk"));
    expect(shareLinkDetails(param(onX(), "url"))).toEqual(details("Copper Desk"));

    leaveField();
    expect(cardDetails(cardImage().getAttribute("src")!)).toEqual(details("Copper Desk"));

    typeName("Silver Desk");
    expect(shareLinkDetails(param(linkedIn(), "url"))).toEqual(details("Silver Desk"));
    expect(shareLinkDetails(param(onX(), "url"))).toEqual(details("Silver Desk"));
    fireEvent.click(copyButton());
    await screen.findByRole("button", { name: /^link copied$/i });
    const writeText = vi.mocked(navigator.clipboard.writeText);
    expect(shareLinkDetails(writeText.mock.calls[0][0])).toEqual(details("Silver Desk"));
  });

  it("AC8: the name is not saved with the session", async () => {
    await openPanel();
    typeName("Copper Desk");
    leaveField();

    expect(cardDetails(cardImage().getAttribute("src")!)).toEqual(details("Copper Desk"));
    expect(storedRaw()).not.toContain("Copper");
  });

  it("AC9: LinkedIn and X are links that open in a new tab with the share link", async () => {
    await openPanel();
    typeName("Copper Desk");

    const linkedInUrl = new URL(linkedIn().getAttribute("href")!);
    expect(linkedInUrl.origin + linkedInUrl.pathname).toBe(
      "https://www.linkedin.com/sharing/share-offsite/"
    );
    expect(shareLinkDetails(linkedInUrl.searchParams.get("url")!)).toEqual(details("Copper Desk"));
    expect(linkedIn()).toHaveAttribute("target", "_blank");

    const xUrl = new URL(onX().getAttribute("href")!);
    expect(xUrl.origin + xUrl.pathname).toBe("https://x.com/intent/tweet");
    expect(shareLinkDetails(xUrl.searchParams.get("url")!)).toEqual(details("Copper Desk"));
    expect(xUrl.searchParams.get("text")).toBe(
      "I ran Copper Desk through ProveIt: Desirability 7/10, Viability 5.5/10, Feasibility 6/10."
    );
    expect(onX()).toHaveAttribute("target", "_blank");
  });

  it.each([
    ["no name was typed", ""],
    ["nothing is left of the name", "🚀 日本"],
  ])("AC9: the X text says my product idea when %s", async (_label, name) => {
    await openPanel();
    if (name) typeName(name);

    expect(param(onX(), "text")).toBe(
      "I ran my product idea through ProveIt: Desirability 7/10, Viability 5.5/10, Feasibility 6/10."
    );
    expect(shareLinkDetails(param(onX(), "url"))).toEqual(details());
    expect(shareLinkDetails(param(linkedIn(), "url"))).toEqual(details());
  });

  it("AC10: COPY LINK copies the share link and says so until the name changes", async () => {
    await openPanel();
    typeName("R&D #1");
    const writeText = vi.mocked(navigator.clipboard.writeText);

    fireEvent.click(screen.getByRole("button", { name: /^copy link$/i }));
    await screen.findByRole("button", { name: /^link copied$/i });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(shareLinkDetails(writeText.mock.calls[0][0])).toEqual(details("R&D #1"));
    expect(screen.queryByText(COPY_FAILED, { exact: false })).toBeNull();

    typeName("Copper Desk");
    expect(screen.getByRole("button", { name: /^copy link$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^link copied$/i })).toBeNull();
  });

  it.each([
    ["refuses", { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }],
    ["has no clipboard", undefined],
  ])("AC10: shows the link as page text when the browser %s", async (_label, clipboard) => {
    setClipboard(clipboard);
    await openPanel();
    typeName("Copper Desk");
    expect(shownLinks()).toHaveLength(0);

    fireEvent.click(copyButton());

    await screen.findByText(COPY_FAILED, { exact: false });
    expect(shownLinks()).toHaveLength(1);
    expect(shareLinkDetails(shownLinks()[0].link)).toEqual(details("Copper Desk"));
    expect(shownLinks()[0].element.closest("input, textarea")).toBeNull();
    for (const field of document.querySelectorAll<HTMLInputElement>("input, textarea")) {
      expect(field.value).not.toContain("proveit.tools/share");
    }
    expect(screen.queryByRole("button", { name: /^link copied$/i })).toBeNull();

    typeName("Silver Desk");
    expect(screen.getByRole("button", { name: /^copy link$/i })).toBeInTheDocument();
    expect(shownLinks()).toHaveLength(1);
    expect(shareLinkDetails(shownLinks()[0].link)).toEqual(details("Silver Desk"));
  });

  it("AC11: DOWNLOAD IMAGE saves the card for the name now in the field", async () => {
    await openPanel();

    expect(await download()).toEqual({ filename: "proveit-scores.png", card: details() });

    typeName("Copper Desk");
    leaveField();
    typeName("Silver Desk"); // still in the field
    expect(await download()).toEqual({
      filename: "proveit-scores.png",
      card: details("Silver Desk"),
    });
  });

  it("AC13: the panel is left out of automatic capture", async () => {
    setClipboard(undefined);
    await openPanel();
    typeName("Copper Desk");
    leaveField();
    fireEvent.click(copyButton());
    await screen.findByText(COPY_FAILED, { exact: false });

    const parts = [
      nameField(),
      cardImage(),
      linkedIn(),
      onX(),
      copyButton(),
      downloadControl(),
      shownLinks()[0].element,
    ];
    for (const part of parts) {
      expect(part.closest(".ph-no-capture")).not.toBeNull();
    }
  });

  it.each([
    ["linkedin", linkedIn],
    ["x", onX],
  ] as const)("AC14: sharing by %s sends one score_shared event", async (method, control) => {
    await openPanel();
    typeName("Copper Desk");
    leaveField();
    vi.mocked(captureEvent).mockClear();

    fireEvent.click(control());

    expect(vi.mocked(captureEvent).mock.calls).toEqual([["score_shared", { method }]]);
  });

  it("AC14: copying the link sends one score_shared event", async () => {
    await openPanel();
    typeName("Copper Desk");
    leaveField();
    vi.mocked(captureEvent).mockClear();

    fireEvent.click(copyButton());
    await screen.findByRole("button", { name: /^link copied$/i });

    expect(vi.mocked(captureEvent).mock.calls).toEqual([["score_shared", { method: "copy" }]]);
  });

  it("AC14: downloading the image sends one score_shared event", async () => {
    await openPanel();
    typeName("Copper Desk");
    leaveField();
    vi.mocked(captureEvent).mockClear();

    await download();

    await waitFor(() =>
      expect(vi.mocked(captureEvent).mock.calls).toEqual([
        ["score_shared", { method: "download" }],
      ])
    );
  });

  it.each([
    ["is refused", { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }],
    ["has no clipboard", undefined],
  ])("AC14: a copy that %s sends no event", async (_label, clipboard) => {
    setClipboard(clipboard);
    await openPanel();

    fireEvent.click(copyButton());
    await screen.findByText(COPY_FAILED, { exact: false });

    expect(scoreShared()).toEqual([]);
  });
});
