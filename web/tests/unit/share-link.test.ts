import { describe, it, expect } from "vitest";
import { tidyName } from "@/lib/share";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) =>
    String.fromCharCode(from + i)
  ).join("");

const EXCLUDED =
  "\u00ad\u0114\u0115\u012c\u012d\u0138\u013f\u0140\u0149\u014e\u014f\u017f";

describe("tidyName", () => {
  it.each([
    ["an ordinary name", "Copper Desk", "Copper Desk"],
    ["an emoji between words", "My 🚀 idea", "My idea"],
    ["line breaks and tabs", "a\nb\tc\r\nd\re", "a b c d e"],
    ["runs of spaces and spaces at the ends", "   My    idea   ", "My idea"],
    ["another alphabet after a word", "Desk 日本", "Desk"],
    ["a decomposed accent", "Cafe\u0301", "Café"],
    ["a decomposed comma below", "S\u0326i T\u0326", "Și Ț"],
    ["characters outside the list", "a\u0000b\u007fc\u00a0d\u200be\u202ef", "abcdef"],
  ])("AC12: tidies %s", (_label, raw, tidy) => {
    expect(tidyName(raw)).toBe(tidy);
  });

  it("AC12: keeps every character on the list", () => {
    const allowed = [
      ...(range(0x21, 0x7e) + range(0xa1, 0x17f) + "‘’“”–—…•€™ȘșȚț"),
    ]
      .filter((c) => !EXCLUDED.includes(c))
      .join("");

    for (let i = 0; i < allowed.length; i += 60) {
      const chunk = allowed.slice(i, i + 60);
      expect(tidyName(chunk)).toBe(chunk);
    }
  });

  it("AC12: removes the Latin characters the list leaves out", () => {
    expect(tidyName(`a${EXCLUDED}b`)).toBe("ab");
  });

  it.each([
    ["an empty name", ""],
    ["only spaces and line breaks", "  \n\t "],
    ["only emoji and another alphabet", "🚀 日本"],
  ])("AC12: leaves nothing of %s", (_label, raw) => {
    expect(tidyName(raw)).toBe("");
  });

  it("AC12: keeps only the first 60 characters", () => {
    const raw = "abcdefghij".repeat(7);
    expect(tidyName(raw)).toBe("abcdefghij".repeat(6));
  });

  it("AC12: leaves no space at the end after cutting to 60", () => {
    expect(tidyName(`${"a".repeat(59)} bcd`)).toBe("a".repeat(59));
  });

  it("AC12: counts the 60 characters after removing and joining", () => {
    const raw = `  🚀🚀🚀   ${"a".repeat(30)}     ${"b".repeat(29)}`;
    expect(tidyName(raw)).toBe(`${"a".repeat(30)} ${"b".repeat(29)}`);
  });
});
