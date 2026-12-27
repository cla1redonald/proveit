import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import FullBundlePointer from "@/components/validate/FullBundlePointer";

it("points to the plugin and sells nothing", () => {
  const { container } = render(<FullBundlePointer />);
  expect(screen.getByRole("link", { name: /claude code/i })).toHaveAttribute("href", "https://claude.com/claude-code");
  expect(screen.queryByRole("button")).toBeNull();
  expect(container.textContent).not.toMatch(/£|free|buy|paid/i);
});
