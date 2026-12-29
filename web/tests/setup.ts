import "@testing-library/jest-dom";
import { vi } from "vitest";

// `after` only works inside a running Next server
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: vi.fn(),
}));
