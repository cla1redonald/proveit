import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import FastStream from "@/components/fast/FastStream";

// Shortened from a real Sonnet 5.6 answer: bold verdict, and bullets after the evidence
const ANSWER = `**Assumption 1: Desirability — Freelancers will let a tool chase clients**
*Picked because: it is a behaviour change.*
Verdict: **CONTRADICTED** (the pain is real)

Evidence:
- [IPSE, Pay Up](https://www.ipse.co.uk/pay-up): Half of freelancers report unpaid work.
- FreeAgent:sends reminders

---

**Quick verdict:** Free tools already do this.

**What next?**
- Run full validation on this idea
data: {"type":"done"}
`;

it("shows the verdict and only the evidence", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(ANSWER)));
  render(<FastStream idea="A tool that chases invoices" onReset={() => {}} />);
  await waitFor(() => expect(screen.getByText("Free tools already do this.")).toBeTruthy());
  expect(screen.getByText(/^contradicted$/i)).toBeTruthy();
  expect(screen.getByRole("link", { name: "IPSE, Pay Up" }).getAttribute("href")).toBe("https://www.ipse.co.uk/pay-up");
  expect(screen.getByText("sends reminders")).toBeTruthy();
  expect(screen.queryByText("Run full validation on this idea")).toBeNull();
});
