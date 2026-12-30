import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import PrivacyPage from "@/app/privacy/page";

const TEXT =
  "if you open the share panel, your three scores, and the idea name if you type one, are sent to ProveIt's server to draw the card. A share link holds the same details, and anyone with the link can see them. ProveIt does not save them, but they can appear in its hosting provider's logs, and browsers, the hosting provider and sites where the link is posted may keep a copy of the card.";

const clean = (text: string | null) => text!.replace(/\s+/g, " ").trim();

/** The headings of the items under "What ProveIt collects". */
function collected() {
  render(<PrivacyPage />);
  const section = screen
    .getByRole("heading", { name: "What ProveIt collects" })
    .closest("section")!;
  return Array.from(section.querySelectorAll("li"));
}

const heading = (item: Element) => clean(item.querySelector("strong")!.textContent);

describe("privacy notice", () => {
  it("pin: keeps what it already lists, in order", () => {
    const headings = collected()
      .map(heading)
      .filter((h) => h !== "Shared score cards:");

    expect(headings).toEqual([
      "Ideas and conversations:",
      "Contact details:",
      "Technical information:",
      "Optional analytics:",
    ]);
  });

  it("AC16: lists shared score cards after ideas and conversations", () => {
    const items = collected();

    expect(items.map(heading).slice(0, 2)).toEqual([
      "Ideas and conversations:",
      "Shared score cards:",
    ]);
    expect(items).toHaveLength(5);
    expect(clean(items[1].textContent)).toBe(`Shared score cards: ${TEXT}`);
  });

  it("AC16: is dated 30 December 2026", () => {
    const { container } = render(<PrivacyPage />);

    expect(clean(container.textContent)).toContain("Last updated 30 December 2026.");
  });
});
