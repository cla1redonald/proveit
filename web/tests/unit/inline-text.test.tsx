import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import InlineText from "@/components/InlineText";

describe("InlineText", () => {
  it("shows bold and links, not their markup", () => {
    const { container } = render(<InlineText text={"**FreeAgent** sends reminders, see [its site](https://a.com/x). Also https://www.b.com/y."} />);
    expect(container.textContent).toBe("FreeAgent sends reminders, see its site. Also b.com/y.");
    expect(container.querySelector("strong")?.textContent).toBe("FreeAgent");
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["https://a.com/x", "https://www.b.com/y"]);
  });

  it("leaves unsafe addresses as text", () => {
    render(<InlineText text="[click](javascript:alert(1))" />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
