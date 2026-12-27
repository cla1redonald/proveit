import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { renderDeckHtml, type DeckData } from "@/lib/deck/template";

const deck: DeckData = {
  ideaSummary: "Invoices",
  scores: { desirability: 7, viability: 5, feasibility: 8 },
  killSignals: null,
  findings: [],
  recommendations: [],
  soWhat: "Test it",
};

it("only says there are no kill signals when the validation recorded none", () => {
  expect(renderDeckHtml(deck)).not.toContain("No critical kill signals");
  expect(renderDeckHtml(deck)).toContain("not recorded");
  expect(renderDeckHtml({ ...deck, killSignals: [] })).toContain("No critical kill signals");
});
