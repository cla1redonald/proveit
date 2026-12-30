// @vitest-environment node
/**
 * Integration tests for GET /api/share-card.
 *
 * The picture is really drawn. fetch is replaced so that any request to another
 * website is recorded and refused.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/share-card/route";

const SCORES = "d=7&v=5.5&f=6";

const realFetch = globalThis.fetch;
let outsideCalls: string[] = [];

beforeEach(() => {
  outsideCalls = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    // next/og loads its own code from a data: address
    if (url.startsWith("data:")) return realFetch(input, init);
    outsideCalls.push(url);
    return Promise.reject(new Error("no outside requests in tests"));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function get(query: string): Promise<Response> {
  return await GET(new NextRequest(`http://localhost/api/share-card?${query}`));
}

async function picture(query: string): Promise<Buffer> {
  const res = await get(query);
  expect(res.status).toBe(200);
  return Buffer.from(await res.arrayBuffer());
}

const named = (name: string) => `${SCORES}&name=${encodeURIComponent(name)}`;

function expectCardPng(png: Buffer): void {
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
}

describe("GET /api/share-card", () => {
  it.each([
    ["without a name", SCORES],
    ["with a name", named("Copper Desk")],
    ["with the lowest and highest scores", "d=1&v=10&f=9.9"],
    ["with a name of 60 wide letters", named("W".repeat(60))],
  ])(
    "AC1: answers 200 with a 1200 by 630 PNG kept for one day, %s",
    async (_label, query) => {
      const res = await get(query);

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const cache = res.headers.get("cache-control") ?? "";
      expect(cache).toMatch(/\bpublic\b/);
      expect(cache).toMatch(/(^|[ ,])max-age=86400\b/);
      // no other lifetime, for browsers or for shared caches
      for (const [, seconds] of cache.matchAll(/max-age=(\d+)/g)) {
        expect(seconds).toBe("86400");
      }
      expect(cache).not.toMatch(/no-store|no-cache|private/);
      expectCardPng(Buffer.from(await res.arrayBuffer()));
    },
    30000
  );

  it.each([
    ["no scores at all", ""],
    ["d missing", "v=5.5&f=6"],
    ["v missing", "d=7&f=6"],
    ["f missing", "d=7&v=5.5"],
    ["d given twice", "d=7&d=7&v=5.5&f=6"],
    ["v given twice", "d=7&v=5.5&v=6&f=6"],
    ["f given twice", "d=7&v=5.5&f=6&f=2"],
    ["an empty score", "d=&v=5.5&f=6"],
    ["a score of 0", "d=0&v=5.5&f=6"],
    ["a score below 1", "d=7&v=0.9&f=6"],
    ["a score above 10", "d=7&v=5.5&f=10.1"],
    ["a score of 11", "d=11&v=5.5&f=6"],
    ["a negative score", "d=-5&v=5.5&f=6"],
    ["two decimal places", "d=7&v=5.55&f=6"],
    ["a word", "d=seven&v=5.5&f=6"],
    ["NaN", "d=7&v=NaN&f=6"],
    ["Infinity", "d=7&v=5.5&f=Infinity"],
    ["a score with /10", "d=7%2F10&v=5.5&f=6"],
    ["a decimal comma", "d=7&v=5%2C5&f=6"],
  ])("AC2: answers 400 for %s", async (_label, query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
  });

  it(
    "AC3: drawing the picture makes no request to another website",
    async () => {
      const names = [
        "🚀 日本",
        "Привет Ωμέγα",
        "مرحبا ไทย 한글",
        "✓ ☃ ♥ ‼ ✨",
        "Ĕĕ Ĭĭ ĸ Ŀŀ ŉ Ŏŏ ſ",
        "My 🚀 idea 漢字",
      ];
      for (const name of names) {
        expectCardPng(await picture(named(name)));
      }

      // every character a name may keep, sixty at a time
      const range = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) =>
          String.fromCharCode(from + i)
        ).join("");
      const allowed = (
        range(0x21, 0x7e) +
        range(0xa1, 0x17f) +
        "‘’“”–—…•€™ȘșȚț"
      ).replace(
        /[\u00ad\u0114\u0115\u012c\u012d\u0138\u013f\u0140\u0149\u014e\u014f\u017f]/g,
        ""
      );
      for (let i = 0; i < allowed.length; i += 60) {
        expectCardPng(await picture(named(allowed.slice(i, i + 60))));
      }

      expect(outsideCalls).toEqual([]);
    },
    60000
  );

  it(
    "AC3: a name with nothing left after tidying gives the same picture as no name",
    async () => {
      const none = await picture(SCORES);
      const nothingLeft = await picture(named("🚀 日本"));
      const real = await picture(named("Copper Desk"));

      expect(nothingLeft.equals(none)).toBe(true);
      expect(real.equals(none)).toBe(false);
      expect(outsideCalls).toEqual([]);
    },
    30000
  );

  it.each([
    ["an emoji and extra spaces", "  My 🚀   idea ", "My idea"],
    ["a line break and a tab", "My\nbig\tidea", "My big idea"],
    ["more than 60 characters", "abcde ".repeat(15), "abcde ".repeat(10).trim()],
  ])(
    "AC12: the picture uses the tidied name, given %s",
    async (_label, raw, tidy) => {
      const fromRaw = await picture(named(raw));
      const fromTidy = await picture(named(tidy));
      const none = await picture(SCORES);

      expect(fromRaw.equals(fromTidy)).toBe(true);
      expect(fromTidy.equals(none)).toBe(false);
    },
    30000
  );

  it(
    "AC12: the picture uses the first name when the address gives two",
    async () => {
      const both = await picture(`${SCORES}&name=Copper&name=Silver`);
      const first = await picture(named("Copper"));
      const second = await picture(named("Silver"));

      expect(both.equals(first)).toBe(true);
      expect(first.equals(second)).toBe(false);
    },
    30000
  );
});
